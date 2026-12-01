//! Run external programs.

use std::{io, path::Path, process::Command};

pub fn thumbnail(input: &Path, output: &Path) -> io::Result<bool> {
    Ok(Command::new("convert").arg(input).args(["-resize", "128x128"]).arg(output).status()?.success())
}

pub fn run_script(script: &Path) -> io::Result<bool> {
    Ok(Command::new("bash").arg(script).status()?.success())
}
