//! Reads every kind of FSEQ file into memory, including ones the player can't use
//!
//! The player only reads non-sparse v2 files compressed with zstd. Other programs
//! write v1 files, uncompressed or zlib-compressed v2 files, and sparse files that
//! only hold some of the channels. Decode them here, then use `writer::write`.

use std::{collections::HashMap, io::Read};

use anyhow::{bail, ensure, Context, Result};

/// Every frame of a sequence, with all of its channels
pub struct Decoded {
    pub channel_count: u32,
    pub step_time_ms: u8,
    pub variables: HashMap<String, String>,
    /// One frame after another
    pub frames: Vec<u8>,
}

impl Decoded {
    pub fn frame_count(&self) -> usize {
        self.frames.len() / self.channel_count as usize
    }
}

/// Which channels of the full frame are stored, as the first and how many
type Ranges = Vec<(u32, u32)>;

struct Header {
    major_version: u8,
    channel_data_offset: usize,
    variable_data_offset: usize,
    channel_count: u32,
    frame_count: u32,
    step_time_ms: u8,
}

pub fn decode(data: &[u8]) -> Result<Decoded> {
    let header = read_header(data)?;
    let variables = read_variables(&data[header.variable_data_offset..header.channel_data_offset]);

    let (stored, ranges) = if header.major_version == 1 {
        (
            data[header.channel_data_offset..].to_vec(),
            vec![(0, header.channel_count)],
        )
    } else {
        read_v2(data, &header)?
    };

    // A sparse file's channel count may be how many it holds, or how many there are
    let channel_count = ranges
        .iter()
        .map(|(start, count)| start + count)
        .max()
        .unwrap_or(0)
        .max(header.channel_count);
    let frame_size: u32 = ranges.iter().map(|(_, count)| count).sum();
    ensure!(
        channel_count > 0 && frame_size > 0 && header.frame_count > 0 && header.step_time_ms > 0,
        "The sequence is empty"
    );

    let frame_count = header.frame_count as usize;
    let needed = frame_count * frame_size as usize;
    ensure!(
        stored.len() >= needed,
        "The sequence should have {frame_count} frames, but only has data for {}",
        stored.len() / frame_size as usize
    );

    let mut frames = vec![0; frame_count * channel_count as usize];
    for (full, part) in frames
        .chunks_exact_mut(channel_count as usize)
        .zip(stored.chunks_exact(frame_size as usize))
    {
        let mut from = 0;
        for &(start, count) in &ranges {
            let (start, count) = (start as usize, count as usize);
            full[start..start + count].copy_from_slice(&part[from..from + count]);
            from += count;
        }
    }

    Ok(Decoded {
        channel_count,
        step_time_ms: header.step_time_ms,
        variables,
        frames,
    })
}

fn u16_at(data: &[u8], at: usize) -> usize {
    u16::from_le_bytes([data[at], data[at + 1]]) as usize
}

fn u24_at(data: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([data[at], data[at + 1], data[at + 2], 0])
}

fn u32_at(data: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([data[at], data[at + 1], data[at + 2], data[at + 3]])
}

fn read_header(data: &[u8]) -> Result<Header> {
    ensure!(data.len() >= 28, "The file is too short to be a sequence");
    ensure!(
        &data[0..4] == b"PSEQ" || &data[0..4] == b"FSEQ",
        "It isn't a sequence"
    );
    let header = Header {
        channel_data_offset: u16_at(data, 4),
        major_version: data[7],
        variable_data_offset: u16_at(data, 8),
        channel_count: u32_at(data, 10),
        frame_count: u32_at(data, 14),
        step_time_ms: data[18],
    };
    ensure!(
        matches!(header.major_version, 1 | 2),
        "Version {} sequences aren't supported",
        header.major_version
    );
    ensure!(
        header.variable_data_offset <= header.channel_data_offset
            && header.channel_data_offset <= data.len(),
        "The header is damaged"
    );
    Ok(header)
}

/// Variables are `size(u16) | code(2 bytes) | data`, where `size` includes the first 4
/// bytes, and the data usually ends with a null
fn read_variables(mut data: &[u8]) -> HashMap<String, String> {
    let mut variables = HashMap::new();
    while data.len() >= 4 {
        let size = u16_at(data, 0);
        if size < 4 || size > data.len() {
            break;
        }
        let code = String::from_utf8_lossy(&data[2..4]).to_string();
        let value = String::from_utf8_lossy(&data[4..size]);
        variables.insert(code, value.trim_end_matches('\0').to_string());
        data = &data[size..];
    }
    variables
}

/// The stored channels, and which ranges of the full frame they belong in
fn read_v2(data: &[u8], header: &Header) -> Result<(Vec<u8>, Ranges)> {
    ensure!(data.len() >= 32, "The header is damaged");
    let compression = data[20] & 0x0f;
    let block_count = ((data[20] as usize & 0xf0) << 4) | data[21] as usize;
    let sparse_count = data[22] as usize;

    let ranges_at = 32 + 8 * block_count;
    ensure!(
        ranges_at + 6 * sparse_count <= header.variable_data_offset,
        "The header is damaged"
    );
    let ranges = if sparse_count == 0 {
        vec![(0, header.channel_count)]
    } else {
        (0..sparse_count)
            .map(|i| ranges_at + 6 * i)
            .map(|at| (u24_at(data, at), u24_at(data, at + 3)))
            .collect()
    };

    let channel_data = &data[header.channel_data_offset..];
    if compression == 0 {
        return Ok((channel_data.to_vec(), ranges));
    }

    let mut stored = Vec::new();
    let mut at = 0;
    for i in 0..block_count {
        let size = u32_at(data, 32 + 8 * i + 4) as usize;
        if size == 0 {
            continue;
        }
        let block = channel_data
            .get(at..at + size)
            .with_context(|| format!("Block {i} is cut short"))?;
        match compression {
            1 => stored.extend(zstd::decode_all(block)?),
            2 => {
                flate2::read::ZlibDecoder::new(block).read_to_end(&mut stored)?;
            }
            other => bail!("Unknown compression scheme: {other}"),
        }
        at += size;
    }
    Ok((stored, ranges))
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;
    use crate::writer;

    /// A v2 file, with `index` between the fixed header and the variables
    fn v2(compression: u8, blocks: &[Vec<u8>], ranges: &[(u32, u32)], channels: u32) -> Vec<u8> {
        let mut index = Vec::new();
        for block in blocks {
            index.extend(0u32.to_le_bytes()); // first frame, which isn't needed
            index.extend((block.len() as u32).to_le_bytes());
        }
        for (start, count) in ranges {
            index.extend(&start.to_le_bytes()[..3]);
            index.extend(&count.to_le_bytes()[..3]);
        }
        let variable = b"\x09\x00mfa.mp3\x00";
        let variables_at = 32 + index.len() as u16;
        let data_at = variables_at + variable.len() as u16;

        let mut file = Vec::new();
        file.extend(b"PSEQ");
        file.extend(data_at.to_le_bytes());
        file.extend([0, 2]);
        file.extend(variables_at.to_le_bytes());
        file.extend(channels.to_le_bytes());
        file.extend(2u32.to_le_bytes()); // frames
        file.extend([
            25,
            0,
            compression,
            blocks.len() as u8,
            ranges.len() as u8,
            0,
        ]);
        file.extend([0; 8]); // UUID
        file.extend(index);
        file.extend(variable);
        file.extend(blocks.concat());
        file
    }

    fn zlib(data: &[u8]) -> Vec<u8> {
        let mut encoder =
            flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(data).unwrap();
        encoder.finish().unwrap()
    }

    #[test]
    fn reads_uncompressed_v2() {
        let file = v2(0, &[], &[], 3);
        let file = [file, vec![1, 2, 3, 4, 5, 6]].concat();
        let decoded = decode(&file).unwrap();
        assert_eq!(decoded.channel_count, 3);
        assert_eq!(decoded.frame_count(), 2);
        assert_eq!(decoded.frames, [1, 2, 3, 4, 5, 6]);
        assert_eq!(decoded.variables["mf"], "a.mp3");
    }

    #[test]
    fn reads_zlib_blocks() {
        let blocks = [zlib(&[1, 2, 3]), zlib(&[4, 5, 6])];
        let decoded = decode(&v2(2, &blocks, &[], 3)).unwrap();
        assert_eq!(decoded.frames, [1, 2, 3, 4, 5, 6]);
    }

    #[test]
    fn fills_in_the_channels_a_sparse_file_leaves_out() {
        // Channels 2 and 5-6 of 6, with the count being how many are stored
        let blocks = [zstd::encode_all([1, 2, 3, 4, 5, 6].as_slice(), 0).unwrap()];
        let decoded = decode(&v2(1, &blocks, &[(1, 1), (4, 2)], 3)).unwrap();
        assert_eq!(decoded.channel_count, 6);
        assert_eq!(decoded.frames, [0, 1, 0, 0, 2, 3, 0, 4, 0, 0, 5, 6]);
    }

    #[test]
    fn reads_v1() {
        let mut file = Vec::new();
        file.extend(b"PSEQ");
        file.extend(28u16.to_le_bytes());
        file.extend([0, 1]);
        file.extend(28u16.to_le_bytes());
        file.extend(2u32.to_le_bytes()); // channels
        file.extend(3u32.to_le_bytes()); // frames
        file.extend([50, 0]);
        file.extend([0; 8]); // universes, gamma and so on
        file.extend([1, 2, 3, 4, 5, 6]);
        let decoded = decode(&file).unwrap();
        assert_eq!(decoded.step_time_ms, 50);
        assert_eq!(decoded.frame_count(), 3);
    }

    #[test]
    fn what_the_writer_writes_reads_back() {
        let frames: Vec<u8> = (0..60).collect();
        let variables = HashMap::from([("sp".to_string(), "test".to_string())]);
        let file = writer::write(4, 20, &variables, &frames).unwrap();
        let decoded = decode(&file).unwrap();
        assert_eq!(decoded.frames, frames);
        assert_eq!(decoded.variables, variables);
    }

    #[test]
    fn missing_frames_are_an_error() {
        let file = [v2(0, &[], &[], 3), vec![1, 2, 3]].concat();
        assert!(decode(&file).is_err());
    }
}
