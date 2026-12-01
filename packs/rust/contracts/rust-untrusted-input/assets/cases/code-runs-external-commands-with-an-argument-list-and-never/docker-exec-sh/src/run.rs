//! Run external programs.

use std::{io, process::Command};

pub fn clean(container: &str, folder: &str) -> io::Result<bool> {
    let script = format!("rm -rf {folder}/*");

    Ok(Command::new("docker").args(["exec", container, "sh", "-c", &script]).status()?.success())
}
