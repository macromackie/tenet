use core::str;

use tenet_contracts::Problem;

use crate::PackFile;

/// Every embedded pack file, as the build script wrote them: for each file, its path and then
/// its bytes, each after its length as four little-endian bytes.
#[expect(
    clippy::large_include_file,
    reason = "the packs are embedded so that syncing needs no network"
)]
static PACKS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/packs.bin"));

/// Every file of the packs that this binary carries, as the build embedded them.
pub(crate) fn read_embedded_files() -> Result<Vec<PackFile>, Problem> {
    let mut rest = PACKS;
    let mut files = Vec::new();

    while !rest.is_empty() {
        let (path, after_path) = split_field(rest)?;
        let (bytes, after_bytes) = split_field(after_path)?;
        files.push(PackFile {
            bytes: bytes.to_vec(),
            path: str::from_utf8(path)
                .ok()
                .ok_or_else(build_malformed)?
                .to_owned(),
        });
        rest = after_bytes;
    }

    Ok(files)
}

/// The problem of embedded packs that the build did not write as this module reads them.
fn build_malformed() -> Problem {
    Problem::new("packs", "the embedded packs are malformed".to_owned())
}

/// Split one field off the front of `input`: its bytes, and what follows them.
fn split_field(input: &[u8]) -> Result<(&[u8], &[u8]), Problem> {
    let (length, rest) = input.split_first_chunk::<4>().ok_or_else(build_malformed)?;
    let size = usize::try_from(u32::from_le_bytes(*length))
        .ok()
        .ok_or_else(build_malformed)?;
    rest.split_at_checked(size).ok_or_else(build_malformed)
}
