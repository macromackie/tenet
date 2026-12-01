//! The real contract documents copied into `tests/documents/`, and the request fixtures.

use core::error::Error;
use std::{fs, path::PathBuf};

/// The product contracts and the spec's example contract copied for these tests.
pub(crate) const DOCUMENTS: [&str; 8] = [
    "clause-state",
    "commands",
    "contract-format",
    "core-boundaries",
    "gate",
    "keepers",
    "packs",
    "refunds",
];

/// The folder of this crate's tests.
pub(crate) fn find_tests_directory() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests")
}

/// The project-style path and text of one copied document.
pub(crate) fn read_document(name: &str) -> Result<(String, String), Box<dyn Error>> {
    let text = fs::read_to_string(
        find_tests_directory()
            .join("documents")
            .join(name)
            .join("CONTRACT.md"),
    )?;
    Ok((format!(".contracts/{name}/CONTRACT.md"), text))
}
