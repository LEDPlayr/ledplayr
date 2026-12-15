use std::{
    collections::HashMap,
    io::{Cursor, Read, Seek, SeekFrom, Write},
};

use anyhow::{bail, Result};
use byteorder::{BigEndian, LittleEndian, WriteBytesExt};

use crate::parser::CompressionType;

/// Most players expect the number of blocks to fit in a byte
const MAX_BLOCKS: usize = 255;
/// Short blocks compress poorly
const MIN_FRAMES_PER_BLOCK: usize = 10;

/// Write a zstd-compressed v2 FSEQ file to a buffer
///
/// `frame_data` is every frame's channels, one frame after another, so its
/// length must be a multiple of `channel_count`.
pub fn write(
    channel_count: u32,
    step_time_ms: u8,
    variables: &HashMap<String, String>,
    frame_data: &[u8],
) -> Result<Vec<u8>> {
    let mut out = Cursor::new(Vec::new());
    write_to(
        channel_count,
        step_time_ms,
        variables,
        frame_data,
        frame_data.len() as u64,
        &mut out,
    )?;
    Ok(out.into_inner())
}

/// Write a zstd-compressed v2 FSEQ file, reading the frames one block at a time, so
/// neither the frames nor the file are ever held in memory whole
///
/// `frames` gives every frame's channels, one frame after another, and is
/// `frame_bytes` long, which must be a multiple of `channel_count`. The header's
/// written first with room for the blocks' sizes, which are filled in at the end.
pub fn write_to(
    channel_count: u32,
    step_time_ms: u8,
    variables: &HashMap<String, String>,
    mut frames: impl Read,
    frame_bytes: u64,
    out: &mut (impl Write + Seek),
) -> Result<()> {
    let channels = channel_count as u64;
    if channels == 0 || frame_bytes == 0 || !frame_bytes.is_multiple_of(channels) {
        bail!("The frames don't have {channel_count} channels");
    }
    let frame_count = usize::try_from(frame_bytes / channels)?;

    let variable_bytes = variable_bytes(variables)?;

    // The player holds a whole block in memory, so don't make one big one
    let frames_per_block = frame_count.div_ceil(MAX_BLOCKS).max(MIN_FRAMES_PER_BLOCK);
    let block_count = frame_count.div_ceil(frames_per_block);

    let variable_data_offset = 32 + 8 * block_count;
    let channel_data_offset = variable_data_offset + variable_bytes.len();

    let start = out.stream_position()?;
    out.write_u32::<BigEndian>(0x50534551)?; // magic "PSEQ"
    out.write_u16::<LittleEndian>(channel_data_offset.try_into()?)?;
    out.write_u8(0)?; // minor_version
    out.write_u8(2)?; // major_version
    out.write_u16::<LittleEndian>(variable_data_offset.try_into()?)?;
    out.write_u32::<LittleEndian>(channel_count)?;
    out.write_u32::<LittleEndian>(frame_count.try_into()?)?;
    out.write_u8(step_time_ms)?;
    out.write_u8(0)?; // flags
    out.write_u8(u8::from(CompressionType::Zstd))?; // and the block count's top 4 bits
    out.write_u8(block_count.try_into()?)?;
    out.write_u8(0)?; // sparse_range_count
    out.write_u8(0)?; // reserved

    let uuid = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64;
    out.write_u64::<LittleEndian>(uuid)?;

    // Each block's first frame and size, the size filled in once it's compressed
    let index_at = out.stream_position()?;
    out.write_all(&vec![0; 8 * block_count])?;
    out.write_all(&variable_bytes)?;
    debug_assert_eq!(out.stream_position()? - start, channel_data_offset as u64);

    let block_bytes = frames_per_block * channel_count as usize;
    let mut block = Vec::with_capacity(block_bytes);
    let mut sizes = Vec::with_capacity(block_count);
    for i in 0..block_count {
        let wanted = block_bytes.min(frame_count * channel_count as usize - i * block_bytes);
        block.clear();
        frames
            .by_ref()
            .take(wanted as u64)
            .read_to_end(&mut block)?;
        if block.len() != wanted {
            bail!("The frames ended early");
        }
        let compressed = zstd::encode_all(block.as_slice(), 0)?;
        out.write_all(&compressed)?;
        sizes.push(compressed.len());
    }

    let end = out.stream_position()?;
    out.seek(SeekFrom::Start(index_at))?;
    for (i, size) in sizes.into_iter().enumerate() {
        out.write_u32::<LittleEndian>((i * frames_per_block).try_into()?)?;
        out.write_u32::<LittleEndian>(size.try_into()?)?;
    }
    out.seek(SeekFrom::Start(end))?;
    Ok(())
}

/// Each variable is `size(u16 LE) | code(2 bytes) | data | 0x00`, where `size`
/// includes its own 4-byte header and the trailing null
fn variable_bytes(variables: &HashMap<String, String>) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    for (code, data) in variables {
        let mut code_bytes = code.bytes().chain([0, 0]);
        bytes.write_u16::<LittleEndian>((4 + data.len() + 1).try_into()?)?;
        bytes.extend(code_bytes.by_ref().take(2));
        bytes.extend(data.as_bytes());
        bytes.push(0);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Seek, Write};

    use tempfile::NamedTempFile;

    use super::*;
    use crate::parser;

    /// The writer as it was, building the whole file in memory, to check the
    /// streaming one against
    fn write_whole(
        channel_count: u32,
        step_time_ms: u8,
        variables: &HashMap<String, String>,
        frame_data: &[u8],
    ) -> Vec<u8> {
        let channels = channel_count as usize;
        let frame_count = frame_data.len() / channels;
        let variable_bytes = variable_bytes(variables).unwrap();
        let frames_per_block = frame_count.div_ceil(MAX_BLOCKS).max(MIN_FRAMES_PER_BLOCK);
        let blocks = frame_data
            .chunks(frames_per_block * channels)
            .map(|block| zstd::encode_all(block, 0).unwrap())
            .collect::<Vec<_>>();
        let variable_data_offset = 32 + 8 * blocks.len();
        let channel_data_offset = variable_data_offset + variable_bytes.len();

        let mut out = Vec::new();
        out.write_u32::<BigEndian>(0x50534551).unwrap();
        out.write_u16::<LittleEndian>(channel_data_offset as u16)
            .unwrap();
        out.extend([0, 2]);
        out.write_u16::<LittleEndian>(variable_data_offset as u16)
            .unwrap();
        out.write_u32::<LittleEndian>(channel_count).unwrap();
        out.write_u32::<LittleEndian>(frame_count as u32).unwrap();
        out.extend([step_time_ms, 0, u8::from(CompressionType::Zstd)]);
        out.extend([blocks.len() as u8, 0, 0]);
        out.write_u64::<LittleEndian>(0).unwrap();
        for (i, block) in blocks.iter().enumerate() {
            out.write_u32::<LittleEndian>((i * frames_per_block) as u32)
                .unwrap();
            out.write_u32::<LittleEndian>(block.len() as u32).unwrap();
        }
        out.extend(variable_bytes);
        for block in blocks {
            out.extend(block);
        }
        out
    }

    /// Frames whose channels count up, so each differs
    fn frames(frame_count: u32, channel_count: u32) -> Vec<u8> {
        (0..frame_count * channel_count)
            .map(|i| (i % 251) as u8)
            .collect()
    }

    /// The file without its uuid, which is when it was written
    fn without_uuid(mut bytes: Vec<u8>) -> Vec<u8> {
        bytes[24..32].fill(0);
        bytes
    }

    #[test]
    fn streaming_gives_the_same_bytes_as_building_it_whole() {
        let mut variables = HashMap::new();
        variables.insert("sp".to_string(), "test".to_string());
        for frame_count in [1, 10, 11, 95, 3000, 4000] {
            let data = frames(frame_count, 6);
            let mut file = tempfile::tempfile().unwrap();
            write_to(
                6,
                25,
                &variables,
                data.as_slice(),
                data.len() as u64,
                &mut file,
            )
            .unwrap();
            file.rewind().unwrap();
            let mut written = Vec::new();
            file.read_to_end(&mut written).unwrap();
            assert_eq!(
                without_uuid(written),
                write_whole(6, 25, &variables, &data),
                "{frame_count} frames"
            );
        }
    }

    #[test]
    fn frames_that_end_early_arent_written() {
        let data = frames(100, 6);
        let mut out = Cursor::new(Vec::new());
        let short = &data[..data.len() - 6];
        let err = write_to(6, 25, &HashMap::new(), short, data.len() as u64, &mut out);
        assert_eq!(err.unwrap_err().to_string(), "The frames ended early");
    }

    #[test]
    fn frames_must_be_whole() {
        let err = write(6, 25, &HashMap::new(), &[0; 13]);
        assert_eq!(
            err.unwrap_err().to_string(),
            "The frames don't have 6 channels"
        );
    }

    #[test]
    fn round_trips_through_the_parser() {
        // Within one block, across a few, and more than 10 frames in each
        for frame_count in [1, 10, 11, 95, 3000] {
            round_trip(frame_count);
        }
    }

    fn round_trip(frame_count: u32) {
        let channel_count: u32 = 6;
        let step_time_ms: u8 = 25;

        let mut frame_data = Vec::new();
        for frame in 0..frame_count {
            for i in 0..channel_count {
                frame_data.push(((frame * channel_count + i) % 256) as u8);
            }
        }

        let mut variables = HashMap::new();
        variables.insert("sp".to_string(), "test".to_string());

        let bytes = write(channel_count, step_time_ms, &variables, &frame_data)
            .expect("write should succeed");

        let mut tmp = NamedTempFile::new().expect("Couldn't create tempfile");
        tmp.write_all(&bytes).expect("Couldn't write tempfile");

        let mut parsed = parser::parse(tmp.path()).expect("parse should succeed");

        assert_eq!(parsed.channel_count, channel_count);
        assert_eq!(parsed.frame_count, frame_count);
        assert_eq!(parsed.step_time_ms, step_time_ms);

        let sp_var = parsed
            .variables
            .iter()
            .find(|v| v.code == "sp")
            .expect("sp variable should be present");
        assert_eq!(sp_var.data, "test");

        for frame in 0..frame_count {
            let got = parsed
                .get_frame(frame)
                .expect("get_frame should succeed")
                .expect("frame should exist");

            let start = (frame * channel_count) as usize;
            let end = start + channel_count as usize;
            assert_eq!(got, frame_data[start..end], "frame {frame} mismatch");
        }
    }
}
