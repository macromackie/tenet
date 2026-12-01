//! Run external programs.

use std::{io, process::Command};

pub fn thumbnail(name: &str) -> io::Result<bool> {
    let line = format!("convert uploads/{name} -resize 128x128 thumbs/{name}");

    Ok(Command::new("sh").arg("-c").arg(line).status()?.success())
}
