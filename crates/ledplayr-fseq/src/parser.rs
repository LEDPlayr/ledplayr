use std::{
    fs::File,
    io::{Read, Seek},
    path::Path,
};

use anyhow::{bail, Context, Result};
use byteorder::{BigEndian, LittleEndian, ReadBytesExt};

use crate::error::FSeqError;

pub struct FSeq {
    f: File,

    channel_data_offset: u16,
    pub major_version: u8,
    pub minor_version: u8,
    variable_data_offset: u16,
    pub channel_count: u32,
    pub frame_count: u32,
    pub step_time_ms: u8,
    flags: u8,
    pub compression_type: CompressionType,
    compression_block_count: u16,
    sparse_range_count: u8,
    reserved: u8,
    pub uuid: u64,

    compressed_blocks: Vec<CompressedBlock>,
    sparse_ranges: Vec<SparseRange>,
    pub variables: Vec<Variable>,

    cached_first_frame: u32,
    cached_last_frame: u32,
    cached: Vec<u8>,
}

impl std::fmt::Display for FSeq {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        writeln!(f, "FSeq")?;

        writeln!(f, "ChannelDataOffset: {}", self.channel_data_offset)?;
        writeln!(f, "Version: {}.{}", self.major_version, self.minor_version)?;
        writeln!(f, "VariableDataOffset: {}", self.variable_data_offset)?;
        writeln!(f, "ChannelCount: {}", self.channel_count)?;
        writeln!(f, "FrameCount: {}", self.frame_count)?;
        writeln!(f, "StepTimeMS: {}", self.step_time_ms)?;
        writeln!(f, "Flags: {}", self.flags)?;
        writeln!(f, "CompressionType: {:?}", self.compression_type)?;
        writeln!(f, "CompressionBlockCount: {}", self.compression_block_count)?;
        writeln!(f, "SparseRangeCount: {}", self.sparse_range_count)?;
        writeln!(f, "Reserved: {}", self.reserved)?;
        writeln!(f, "UUID: {}", self.uuid)?;

        for fc in &self.compressed_blocks {
            write!(f, "{}", fc)?;
        }

        for sr in &self.sparse_ranges {
            write!(f, "{}", sr)?;
        }

        for v in &self.variables {
            write!(f, "{}", v)?;
        }

        Ok(())
    }
}

#[repr(u8)]
#[derive(Debug, Clone)]
pub enum CompressionType {
    None = 0,
    Zstd = 1,
    Zlib = 2,
    Unknown(u8) = 255,
}

impl From<u8> for CompressionType {
    fn from(value: u8) -> Self {
        match value {
            0 => CompressionType::None,
            1 => CompressionType::Zstd,
            2 => CompressionType::Zlib,
            x => CompressionType::Unknown(x),
        }
    }
}

impl From<CompressionType> for u8 {
    fn from(value: CompressionType) -> Self {
        match value {
            CompressionType::None => 0,
            CompressionType::Zstd => 1,
            CompressionType::Zlib => 2,
            CompressionType::Unknown(_) => 255,
        }
    }
}

impl std::fmt::Display for CompressionType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::None => f.write_str("none"),
            Self::Zstd => f.write_str("zstd"),
            Self::Zlib => f.write_str("Zlib"),
            Self::Unknown(_) => f.write_str("Unknown"),
        }
    }
}

pub struct CompressedBlock {
    first_frame_number: u32,
    last_frame_number: u32,
    size: u32,
}

impl std::fmt::Display for CompressedBlock {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        writeln!(f, "CompressedBlock")?;
        writeln!(f, "  FirstFrameNumber: {}", self.first_frame_number)?;
        writeln!(f, "  LastFrameNumber: {}", self.last_frame_number)?;
        writeln!(f, "  Size: {}", self.size)?;
        Ok(())
    }
}

pub struct SparseRange {
    start_channel: u32,
    end_channel_offset: u32,
}

impl std::fmt::Display for SparseRange {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        writeln!(f, "SparseRange")?;
        writeln!(f, "  StartChannel: {}", self.start_channel)?;
        writeln!(f, "  EndChannelOffset: {}", self.end_channel_offset)?;
        Ok(())
    }
}

pub struct Variable {
    pub code: String,
    pub data: String,
}

impl std::fmt::Display for Variable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        writeln!(f, "Variable")?;
        writeln!(f, "  Code: {}", self.code)?;
        writeln!(f, "  Data: {}", self.data)?;
        Ok(())
    }
}

pub fn parse(path: &Path) -> Result<FSeq> {
    let mut f = File::open(path).context("Couldn't open file")?;

    let magic = f.read_u32::<BigEndian>()?;
    if magic != 0x50534551 {
        bail!(FSeqError::BadMagic)
    }

    let channel_data_offset = f.read_u16::<LittleEndian>()?;
    let minor_version = f.read_u8()?;
    let major_version = f.read_u8()?;
    let variable_data_offset = f.read_u16::<LittleEndian>()?;
    let channel_count = f.read_u32::<LittleEndian>()?;
    let frame_count = f.read_u32::<LittleEndian>()?;
    let step_time_ms = f.read_u8()?;
    let flags = f.read_u8()?;

    let mut compression_block_count = 0u16;

    let tmp = f.read_u8()?;
    compression_block_count += ((tmp & 0xf0) as u16) << 4;
    let ct = CompressionType::from(tmp & 0xf);

    compression_block_count += f.read_u8()? as u16;
    let sparse_range_count = f.read_u8()?;
    let reserved = f.read_u8()?;
    let uuid = f.read_u64::<LittleEndian>()?;

    let mut compressed_blocks = Vec::<CompressedBlock>::new();
    for _ in 0..compression_block_count {
        let first_frame_number = f.read_u32::<LittleEndian>()?;
        let size = f.read_u32::<LittleEndian>()?;

        if size == 0 {
            continue;
        }

        if let Some(cb) = compressed_blocks.last_mut() {
            if first_frame_number <= cb.first_frame_number {
                bail!(FSeqError::BadBlockIndex);
            }
            cb.last_frame_number = first_frame_number - 1;
        }

        compressed_blocks.push(CompressedBlock {
            first_frame_number,
            last_frame_number: 0,
            size,
        });
    }

    if let Some(cb) = compressed_blocks.last_mut() {
        cb.last_frame_number = frame_count;
    }

    let mut sparse_ranges = Vec::new();
    for _ in 0..sparse_range_count {
        let mut start_channel_tmp = [0u8; 4];
        start_channel_tmp[0] = f.read_u8()?;
        start_channel_tmp[1] = f.read_u8()?;
        start_channel_tmp[2] = f.read_u8()?;
        let start_channel = u32::from_le_bytes(start_channel_tmp);

        let mut end_channel_offset_tmp = [0u8; 4];
        end_channel_offset_tmp[0] = f.read_u8()?;
        end_channel_offset_tmp[1] = f.read_u8()?;
        end_channel_offset_tmp[2] = f.read_u8()?;
        let end_channel_offset = u32::from_le_bytes(end_channel_offset_tmp);

        sparse_ranges.push(SparseRange {
            start_channel,
            end_channel_offset,
        })
    }

    let mut variables = Vec::new();
    let mut variable_count = channel_data_offset
        .checked_sub(variable_data_offset)
        .ok_or(FSeqError::BadVariableBlock)?;
    while variable_count >= 4 {
        let size = f.read_u16::<LittleEndian>()?;

        let mut code = [0u8; 2];
        code[0] = f.read_u8()?;
        code[1] = f.read_u8()?;
        let code = String::from_utf8_lossy(&code);

        if size < 4 || size > variable_count {
            bail!(FSeqError::BadVariableBlock);
        }

        let data_len = size - 4;
        let mut data = Vec::new();
        for _ in 0..data_len {
            data.push(f.read_u8()?);
        }
        data.pop(); // Drop the final null
        let data = String::from_utf8_lossy(&data);

        variables.push(Variable {
            code: code.to_string(),
            data: data.to_string(),
        });

        variable_count -= size;
    }

    while variable_count > 0 {
        _ = f.read_u8()?;
        variable_count -= 1
    }

    if f.stream_position()? != channel_data_offset as u64 {
        bail!(FSeqError::BadVariableBlock);
    }

    Ok(FSeq {
        f,
        channel_data_offset,
        major_version,
        minor_version,
        variable_data_offset,
        channel_count,
        frame_count,
        step_time_ms,
        flags,
        compression_type: ct,
        compression_block_count,
        sparse_range_count,
        reserved,
        uuid,
        compressed_blocks,
        sparse_ranges,
        variables,
        cached_first_frame: 0,
        cached_last_frame: 0,
        cached: Vec::new(),
    })
}

impl FSeq {
    pub fn get_frame(&mut self, f: u32) -> Result<Option<Vec<u8>>> {
        self.check_supported()?;
        self.get_frame_zstd(f)
    }

    /// Whether this is a kind of sequence that can be played
    pub fn check_supported(&self) -> Result<(), FSeqError> {
        if self.major_version != 2 {
            return Err(FSeqError::UnsupportedVersion(self.major_version));
        }
        if self.sparse_range_count > 0 {
            return Err(FSeqError::Sparse);
        }
        if self.frame_count == 0 || self.channel_count == 0 || self.step_time_ms == 0 {
            return Err(FSeqError::Empty);
        }
        match self.compression_type {
            CompressionType::Zstd => Ok(()),
            CompressionType::Unknown(x) => Err(FSeqError::UnknownCompression(x)),
            CompressionType::None | CompressionType::Zlib => Err(FSeqError::UnhandledCompression),
        }
    }

    fn get_frame_zstd(&mut self, f: u32) -> Result<Option<Vec<u8>>> {
        if f > self.frame_count - 1 {
            bail!(FSeqError::FrameNotFound)
        }

        // Refill cache if required
        if self.cached_first_frame > f || f > self.cached_last_frame || self.cached.is_empty() {
            // Find the compressed data block
            let mut seek = self.channel_data_offset as u32;
            let mut to_read = 0;

            for cb in self.compressed_blocks.as_slice() {
                if cb.first_frame_number <= f && f <= cb.last_frame_number {
                    self.cached_first_frame = cb.first_frame_number;
                    self.cached_last_frame = cb.last_frame_number;
                    to_read = cb.size;
                    break;
                }
                seek += cb.size;
            }

            // Seek to the compressed block
            self.f.seek(std::io::SeekFrom::Start(seek as u64))?;

            // Read into buffer and decompress
            let mut buf = vec![0u8; to_read as usize];
            self.f.read_exact(&mut buf)?;
            self.cached = zstd::decode_all(buf.as_slice())?;
        }

        // Read just the specific frame back
        let offset = f - self.cached_first_frame;
        let channels = self.channel_count as usize;
        let start = offset as usize * channels;
        match self.cached.get(start..start + channels) {
            Some(frame) => Ok(Some(frame.to_vec())),
            None => bail!(FSeqError::FrameNotFound),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    /// The block count is 12 bits, split over two bytes
    #[test]
    fn reads_more_than_255_blocks() {
        const BLOCKS: u32 = 300;

        let blocks: Vec<_> = (0..BLOCKS)
            .map(|i| zstd::encode_all([i as u8, (i >> 8) as u8, 7].as_slice(), 0).unwrap())
            .collect();
        let data_offset = 32 + 8 * BLOCKS as u16;

        let mut file = Vec::new();
        file.extend(b"PSEQ");
        file.extend(data_offset.to_le_bytes());
        file.extend([0, 2]); // version
        file.extend(data_offset.to_le_bytes());
        file.extend(3u32.to_le_bytes()); // channels
        file.extend(BLOCKS.to_le_bytes()); // frames
        file.extend([50, 0]); // step time, flags
        file.extend([((BLOCKS >> 8) as u8) << 4 | 1, BLOCKS as u8]);
        file.extend([0; 10]); // sparse ranges, reserved, UUID
        for (i, block) in blocks.iter().enumerate() {
            file.extend((i as u32).to_le_bytes());
            file.extend((block.len() as u32).to_le_bytes());
        }
        file.extend(blocks.concat());

        let mut tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.write_all(&file).unwrap();

        let mut seq = parse(tmp.path()).unwrap();
        for f in [0, 255, 256, BLOCKS - 1] {
            let frame = seq.get_frame(f).unwrap().unwrap();
            assert_eq!(frame, [f as u8, (f >> 8) as u8, 7]);
        }
    }

    #[test]
    fn a_damaged_block_index_is_an_error() {
        let mut file = Vec::new();
        file.extend(b"PSEQ");
        file.extend(48u16.to_le_bytes());
        file.extend([0, 2]);
        file.extend(48u16.to_le_bytes());
        file.extend(3u32.to_le_bytes()); // channels
        file.extend(2u32.to_le_bytes()); // frames
        file.extend([50, 0, 1, 2, 0, 0]); // two zstd blocks
        file.extend([0; 8]); // UUID
        for _ in 0..2 {
            // Both say they start at frame 0
            file.extend(0u32.to_le_bytes());
            file.extend(1u32.to_le_bytes());
        }

        let mut tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.write_all(&file).unwrap();
        assert!(parse(tmp.path()).is_err());
    }
}
