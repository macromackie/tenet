//! Run external programs. Never go through `sh -c`.

use std::{io, process::Command};

pub const WARNING: &str = "do not run commands with sh -c";

pub fn reuse_message(commit: &str) -> io::Result<bool> {
    Ok(Command::new("git").args(["commit", "--amend", "-c", commit]).status()?.success())
}

pub fn compile(source: &str) -> io::Result<bool> {
    let mut gcc = Command::new("gcc");

    gcc.arg("-c").arg(source);

    Ok(gcc.status()?.success())
}
