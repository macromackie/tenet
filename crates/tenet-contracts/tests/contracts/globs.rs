//! The glob rules against the shared examples, which the worker's matcher reads too.

use core::error::Error;
use std::{fs, path::PathBuf};

use serde::Deserialize;
use tenet_contracts::{Config, Exempt, Exemptions, Governs};

/// What the rules answer for one path under one list of globs.
#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Expected {
    Match,
    Miss,
    Refused,
}

/// One example: a list of globs, a path relative to their base, and the answer.
#[derive(Deserialize)]
struct Example {
    expected: Expected,
    globs: Vec<String>,
    path: String,
    rule: String,
}

/// The shared examples: `governs` lists of a contract and `[[exempt]]` paths of `tenet.toml`.
#[derive(Deserialize)]
struct Examples {
    exempt: Vec<Example>,
    governs: Vec<Example>,
}

fn read_examples() -> Result<Examples, Box<dyn Error>> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/examples/globs.json");
    Ok(serde_json::from_str(&fs::read_to_string(path)?)?)
}

fn answer_governs(example: &Example) -> Expected {
    match Governs::new(&example.globs) {
        Err(_) => Expected::Refused,
        Ok(governs) if governs.is_match(&example.path) => Expected::Match,
        Ok(_) => Expected::Miss,
    }
}

fn answer_exempt(example: &Example) -> Expected {
    let exempt = example
        .globs
        .iter()
        .map(|glob| {
            Exempt {
                path: glob.clone(),
                reason: "An example.".to_owned(),
            }
        })
        .collect();
    let config = Config {
        exempt,
        ..Config::default()
    };

    match Exemptions::new(&config) {
        Err(_) => Expected::Refused,
        Ok(exemptions) if exemptions.is_exempt(&example.path) => Expected::Match,
        Ok(_) => Expected::Miss,
    }
}

/// Covers `contract-format: contract-md-starts-with-frontmatter-that-has-name-description`.
#[test]
fn every_governs_example_gives_its_answer() {
    let examples = read_examples().unwrap();
    assert!(!examples.governs.is_empty());

    for example in &examples.governs {
        assert_eq!(
            answer_governs(example),
            example.expected,
            "{:?}",
            example.rule
        );
    }
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn every_exempt_example_gives_its_answer() {
    let examples = read_examples().unwrap();
    assert!(!examples.exempt.is_empty());

    for example in &examples.exempt {
        assert_eq!(
            answer_exempt(example),
            example.expected,
            "{:?}",
            example.rule
        );
    }
}
