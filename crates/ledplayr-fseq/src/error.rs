use thiserror::Error;

#[derive(Debug, Error)]
pub enum FSeqError {
    #[error("Bad magic number")]
    BadMagic,
    #[error("The block index is damaged")]
    BadBlockIndex,
    #[error("Bad variable block")]
    BadVariableBlock,
    #[error("Only version 2 sequences are supported, not version {0}")]
    UnsupportedVersion(u8),
    #[error("The sequence is empty")]
    Empty,
    #[error("Only zstd compression is supported")]
    UnhandledCompression,
    #[error("Unknown compression scheme: {0}")]
    UnknownCompression(u8),
    #[error("Sparse sequences aren't supported")]
    Sparse,
    #[error("Frame not found")]
    FrameNotFound,
}
