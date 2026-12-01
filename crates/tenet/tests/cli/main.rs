//! Runs of the built `tenet` binary: arguments, streams, exit codes and the real engine.

extern crate alloc;

mod arguments;
mod engine;
mod project;
mod replay;
mod schema;
mod settings;

use core::error::Error;
use std::{
    env,
    ffi::{OsStr, OsString},
    io,
    path::Path,
    process::{Command, Output},
};

use serde_json::Value;

/// The git name every run is given, so the signing commands can run.
const PERSON: &str = "Test Person";

/// Run the binary in `folder` with a small, fixed environment and the test's `PATH`.
fn run_tenet(folder: &Path, arguments: &[&str]) -> io::Result<Output> {
    run_tenet_with(folder, arguments, &settings::read_path(), folder)
}

/// Run the binary in `folder` with `path` as `PATH` and `home` as the home and cache folder.
/// Git reads no configuration file, and its name is [`PERSON`].
fn run_tenet_with(
    folder: &Path,
    arguments: &[&str],
    path: &OsString,
    home: &Path,
) -> io::Result<Output> {
    run_tenet_env(folder, arguments, path, home, &[])
}

/// [`tenet_with`], with `vars` set on top.
fn run_tenet_env(
    folder: &Path,
    arguments: &[&str],
    path: &OsString,
    home: &Path,
    vars: &[(&str, &OsStr)],
) -> io::Result<Output> {
    Command::new(env!("CARGO_BIN_EXE_tenet"))
        .args(arguments)
        .current_dir(folder)
        .env_clear()
        .env("PATH", path)
        .env("HOME", home)
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("RUST_BACKTRACE", "1")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_COUNT", "1")
        .env("GIT_CONFIG_KEY_0", "user.name")
        .env("GIT_CONFIG_VALUE_0", PERSON)
        .envs(vars.iter().copied())
        .output()
}

fn decode_text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// The JSON documents on standard output.
fn parse_documents(output: &Output) -> Result<Vec<Value>, Box<dyn Error>> {
    let stdout = decode_text(&output.stdout);
    let parsed: Result<Vec<Value>, _> = serde_json::Deserializer::from_str(&stdout)
        .into_iter::<Value>()
        .collect();
    Ok(parsed?)
}

/// The one JSON document on standard output, when there is exactly one and it ends with a
/// newline.
fn find_single_document(output: &Output) -> Result<Option<Value>, Box<dyn Error>> {
    let mut found = parse_documents(output)?;
    let one = found.len() == 1 && output.stdout.ends_with(b"}\n");
    Ok(found.pop().filter(|_| one))
}

/// The failure code of the one JSON document on standard output.
fn read_failure_code(output: &Output) -> Result<Option<String>, Box<dyn Error>> {
    Ok(find_single_document(output)?
        .as_ref()
        .and_then(|document| document.pointer("/failure/code"))
        .and_then(Value::as_str)
        .map(str::to_owned))
}
