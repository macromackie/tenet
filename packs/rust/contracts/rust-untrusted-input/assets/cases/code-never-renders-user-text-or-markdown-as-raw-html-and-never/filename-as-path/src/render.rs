//! Store an attachment.

use std::{fs, io, path::Path};

pub fn store_attachment(folder: &Path, filename: &str, bytes: &[u8]) -> io::Result<()> {
    fs::write(folder.join(filename), bytes)
}
