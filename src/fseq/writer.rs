use std::collections::HashMap;

use anyhow::Result;
use byteorder::{BigEndian, LittleEndian, WriteBytesExt};

use crate::fseq::parser::CompressionType;

/// Write a single-channel-data-block, zstd-compressed, v2 fseq file to a byte
/// buffer. The byte layout produced here is the exact inverse of what
/// `fseq::parser::parse`/`get_frame` read back - see that module for the
/// authoritative spec this must round-trip through.
///
/// `frame_data` must be exactly `frame_count * channel_count` bytes: every
/// frame's channel bytes concatenated in order.
pub fn write(
    channel_count: u32,
    frame_count: u32,
    step_time_ms: u8,
    variables: &HashMap<String, String>,
    frame_data: &[u8],
) -> Result<Vec<u8>> {
    // Variable header block: each entry is `size(u16 LE) | code(2 bytes) |
    // data | 0x00`, where `size` includes its own 4-byte header plus the
    // trailing null the parser strips off.
    let mut variable_bytes = Vec::new();
    for (code, data) in variables.iter() {
        let code_src = code.as_bytes();
        let code_bytes = [
            *code_src.first().unwrap_or(&0),
            *code_src.get(1).unwrap_or(&0),
        ];

        let data_bytes = data.as_bytes();
        let size: u16 = 4 + data_bytes.len() as u16 + 1;
        variable_bytes.write_u16::<LittleEndian>(size)?;
        variable_bytes.extend_from_slice(&code_bytes);
        variable_bytes.extend_from_slice(data_bytes);
        variable_bytes.push(0u8);
    }

    // Single compression block covering every frame.
    let compressed = zstd::encode_all(frame_data, 0)?;

    // 32-byte fixed header + one 8-byte compressed-block-table entry.
    let variable_data_offset: u16 = 40;
    let channel_data_offset: u16 = variable_data_offset + variable_bytes.len() as u16;

    let mut out = Vec::new();

    out.write_u32::<BigEndian>(0x50534551)?; // magic "PSEQ"
    out.write_u16::<LittleEndian>(channel_data_offset)?;
    out.write_u8(0)?; // minor_version
    out.write_u8(2)?; // major_version
    out.write_u16::<LittleEndian>(variable_data_offset)?;
    out.write_u32::<LittleEndian>(channel_count)?;
    out.write_u32::<LittleEndian>(frame_count)?;
    out.write_u8(step_time_ms)?;
    out.write_u8(0)?; // flags

    // High nibble = top bits of the 12-bit compression_block_count (0, since
    // our count of 1 fits entirely in the low byte below); low nibble =
    // compression type.
    out.write_u8(u8::from(CompressionType::Zstd))?;
    out.write_u8(1)?; // compression_block_count (low byte) = 1 block
    out.write_u8(0)?; // sparse_range_count = 0
    out.write_u8(0)?; // reserved

    let uuid = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64;
    out.write_u64::<LittleEndian>(uuid)?;

    // Compressed-block table: one entry, first_frame_number=0.
    out.write_u32::<LittleEndian>(0)?;
    out.write_u32::<LittleEndian>(compressed.len() as u32)?;

    // No sparse ranges.

    out.extend_from_slice(&variable_bytes);
    debug_assert_eq!(out.len(), channel_data_offset as usize);

    out.extend_from_slice(&compressed);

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
        let channel_count: u32 = 6;
        let frame_count: u32 = 10;
        let step_time_ms: u8 = 25;

        let mut frame_data = Vec::new();
        for frame in 0..frame_count {
            for i in 0..channel_count {
                frame_data.push(((frame * channel_count + i) % 256) as u8);
            }
        }

        let mut variables = HashMap::new();
        variables.insert("sp".to_string(), "test".to_string());

        let bytes = write(
            channel_count,
            frame_count,
            step_time_ms,
            &variables,
            &frame_data,
        )
        .expect("write should succeed");

        let mut tmp = NamedTempFile::new().expect("Couldn't create tempfile");
        tmp.write_all(&bytes).expect("Couldn't write tempfile");

        let mut parsed =
            parser::parse(tmp.path().to_str().expect("path")).expect("parse should succeed");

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
