//! Run a tool for a request.

use std::{io, process::Command};

pub struct Request {
    pub tool: String,
    pub input: String,
}

pub fn run(request: &Request) -> io::Result<bool> {
    Ok(Command::new(&request.tool).arg(&request.input).status()?.success())
}
