use std::collections::HashMap;

use anyhow::{bail, Result};
use byteorder::{BigEndian, LittleEndian, WriteBytesExt};

use crate::fseq::parser::CompressionType;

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
    let channels = channel_count as usize;
    if channels == 0 || frame_data.is_empty() || !frame_data.len().is_multiple_of(channels) {
        bail!("The frames don't have {channel_count} channels");
    }
    let frame_count = frame_data.len() / channels;

    // Each variable is `size(u16 LE) | code(2 bytes) | data | 0x00`, where
    // `size` includes its own 4-byte header and the trailing null
    let mut variable_bytes = Vec::new();
    for (code, data) in variables {
        let mut code_bytes = code.bytes().chain([0, 0]);
        variable_bytes.write_u16::<LittleEndian>((4 + data.len() + 1).try_into()?)?;
        variable_bytes.extend(code_bytes.by_ref().take(2));
        variable_bytes.extend(data.as_bytes());
        variable_bytes.push(0);
    }

    // The player holds a whole block in memory, so don't make one big one
    let frames_per_block = frame_count.div_ceil(MAX_BLOCKS).max(MIN_FRAMES_PER_BLOCK);
    let blocks = frame_data
        .chunks(frames_per_block * channels)
        .map(|block| zstd::encode_all(block, 0))
        .collect::<std::io::Result<Vec<_>>>()?;

    let variable_data_offset = 32 + 8 * blocks.len();
    let channel_data_offset = variable_data_offset + variable_bytes.len();

    let mut out = Vec::new();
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
    out.write_u8(blocks.len().try_into()?)?;
    out.write_u8(0)?; // sparse_range_count
    out.write_u8(0)?; // reserved

    let uuid = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64;
    out.write_u64::<LittleEndian>(uuid)?;

    for (i, block) in blocks.iter().enumerate() {
        out.write_u32::<LittleEndian>((i * frames_per_block).try_into()?)?;
        out.write_u32::<LittleEndian>(block.len().try_into()?)?;
    }

    out.extend(variable_bytes);
    debug_assert_eq!(out.len(), channel_data_offset);
    for block in blocks {
        out.extend(block);
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use tempfile::NamedTempFile;

    use super::*;
    use crate::fseq::parser;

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
