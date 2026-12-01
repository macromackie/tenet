//! Read an upload with a size limit.

use std::io::{self, Read};

/// The most bytes an upload may hold.
const MAX_UPLOAD_BYTES: u64 = 1_048_576;

/// Read at most `MAX_UPLOAD_BYTES` from `reader`.
pub fn read_limited(reader: impl Read) -> io::Result<Vec<u8>> {
    let mut body = Vec::new();

    reader.take(MAX_UPLOAD_BYTES).read_to_end(&mut body)?;

    Ok(body)
}
