//! Hashes of files and of file sets.

use alloc::collections::BTreeMap;
use std::fs;

use tenet_contracts::{hash_bytes, hash_file, hash_files, hash_set, hash_text};

/// Covers `contract-format: hashes-are-blake3-over-file-bytes-as-they-are-written-as-blake3`.
#[test]
fn a_file_hash_is_blake3_over_the_bytes_as_they_are() {
    let lf = hash_bytes(b"one\ntwo\n");
    assert_eq!(
        lf,
        format!("blake3:{}", blake3::hash(b"one\ntwo\n").to_hex())
    );
    assert_eq!(
        hash_bytes(b"one\r\ntwo\r\n"),
        format!("blake3:{}", blake3::hash(b"one\r\ntwo\r\n").to_hex())
    );
    assert_ne!(hash_bytes(b"one\r\ntwo\r\n"), lf);
    assert_eq!(hash_text("one\ntwo\n"), lf);
    assert_ne!(hash_bytes(b"one\rtwo\n"), lf);
    assert_eq!(lf.len(), "blake3:".len() + 64);
}

/// Covers `contract-format: hashes-are-blake3-over-file-bytes-as-they-are-written-as-blake3`.
#[test]
fn a_set_hash_hashes_sorted_path_nul_hash_lf_lines() {
    let files = BTreeMap::from([
        ("src/b.ts".to_owned(), "blake3:bb".to_owned()),
        ("src/a.ts".to_owned(), "blake3:aa".to_owned()),
    ]);
    let lines = "src/a.ts\0blake3:aa\nsrc/b.ts\0blake3:bb\n";
    assert_eq!(
        hash_set(&files),
        format!("blake3:{}", blake3::hash(lines.as_bytes()).to_hex())
    );
}

/// Covers `contract-format: hashes-are-blake3-over-file-bytes-as-they-are-written-as-blake3`.
#[test]
fn project_files_hash_as_a_set_and_a_missing_file_has_no_hash() {
    let directory = tempfile::tempdir().unwrap();
    fs::create_dir_all(directory.path().join("src")).unwrap();
    fs::write(directory.path().join("src/a.ts"), "a\r\n").unwrap();
    assert_eq!(
        hash_file(&directory.path().join("src/a.ts")).unwrap(),
        Some(hash_bytes(b"a\r\n"))
    );
    assert_eq!(hash_file(&directory.path().join("missing")).unwrap(), None);
    let expected = hash_set(&BTreeMap::from([(
        "src/a.ts".to_owned(),
        hash_bytes(b"a\r\n"),
    )]));
    let files = ["src/a.ts".to_owned(), "src/gone.ts".to_owned()];
    assert_eq!(hash_files(directory.path(), &files).unwrap(), expected);
}
