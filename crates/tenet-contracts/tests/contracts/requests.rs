//! The request fixtures of the worker protocol.

use core::error::Error;
use std::{fs, path::PathBuf};

use serde_json::Value;

/// The JSON of one request fixture.
pub(crate) fn read_request(job: &str) -> Result<Value, Box<dyn Error>> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../protocol/fixtures/requests")
        .join(format!("{job}.json"));
    Ok(serde_json::from_str(&fs::read_to_string(path)?)?)
}
