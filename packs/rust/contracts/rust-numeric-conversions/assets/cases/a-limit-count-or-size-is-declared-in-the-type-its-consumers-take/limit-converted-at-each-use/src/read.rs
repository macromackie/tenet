//! Read an upload with a size limit.

use std::io::{self, Read};

/// The most bytes an upload may hold.
const MAX_UPLOAD_BYTES: usize = 1_048_576;

/// Read at most `MAX_UPLOAD_BYTES` from `reader`.
pub fn read_limited(reader: impl Read) -> io::Result<Vec<u8>> {
    let limit = u64::try_from(MAX_UPLOAD_BYTES).map_err(io::Error::other)?;
    let mut body = Vec::new();

    reader.take(limit).read_to_end(&mut body)?;

    Ok(body)
}

/// Tell whether a declared length is too large.
pub fn is_too_large(declared_bytes: u64) -> io::Result<bool> {
    Ok(declared_bytes > u64::try_from(MAX_UPLOAD_BYTES).map_err(io::Error::other)?)
}
