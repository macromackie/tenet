//! Chunked uploads.

/// The size of an upload of `chunks` chunks of `chunk_bytes` each.
pub fn total_bytes(chunks: u64, chunk_bytes: u64) -> Option<u64> {
    let total = chunks * chunk_bytes;

    (total > 0).then_some(total)
}
