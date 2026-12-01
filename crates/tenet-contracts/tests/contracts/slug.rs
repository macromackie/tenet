//! The clause id slug against the shared vectors.

use core::error::Error;
use std::{fs, path::PathBuf};

use serde::Deserialize;
use tenet_contracts::{CLAUSE_ID_CHARACTERS, derive_clause_id};

#[derive(Deserialize)]
struct Vector {
    id: String,
    sentence: String,
}

fn read_vectors() -> Result<Vec<Vector>, Box<dyn Error>> {
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../protocol/fixtures/slug-vectors.json");
    Ok(serde_json::from_str(&fs::read_to_string(path)?)?)
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
#[test]
fn every_shared_vector_gives_its_id() {
    let vectors = read_vectors().unwrap();
    assert!(!vectors.is_empty());

    for vector in vectors {
        assert_eq!(
            derive_clause_id(&vector.sentence),
            vector.id,
            "{:?}",
            vector.sentence
        );
    }
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
#[test]
fn a_long_slug_is_cut_at_a_dash_and_never_ends_with_one() {
    let sentence = "word ".repeat(40);
    let id = derive_clause_id(&sentence);
    assert!(id.len() <= CLAUSE_ID_CHARACTERS);
    assert!(!id.ends_with('-'));
    assert!(id.starts_with("word-word"));
    assert_eq!(derive_clause_id("--A--"), "a");
    assert_eq!(derive_clause_id("..."), "");
}
