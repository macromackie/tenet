//! Run external programs.

use std::{io, process::Command};

pub fn archive(folder: &str) -> io::Result<bool> {
    let mut shell = Command::new("/bin/bash");

    shell.args(["-lc", &format!("tar czf out.tgz {folder}")]);

    Ok(shell.status()?.success())
}
