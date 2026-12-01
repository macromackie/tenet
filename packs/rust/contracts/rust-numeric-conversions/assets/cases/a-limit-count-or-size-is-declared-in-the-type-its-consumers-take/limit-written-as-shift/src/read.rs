//! Read an upload with a size limit.

use std::io::{self, Read};

/// The most bytes an upload may hold: one mebibyte.
const MAX_UPLOAD_BYTES: u64 = 1 << 20;

/// Read at most `MAX_UPLOAD_BYTES` from `reader`.
pub fn read_limited<R: Read>(reader: R) -> io::Result<Vec<u8>> {
    let mut body = Vec::new();

    Read::take(reader, MAX_UPLOAD_BYTES).read_to_end(&mut body)?;

    Ok(body)
}
