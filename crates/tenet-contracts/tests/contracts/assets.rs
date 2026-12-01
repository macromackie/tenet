//! Receipts and cases files under a contract's `assets/` folder.

use alloc::collections::BTreeMap;
use std::{fs, io, path::Path};

use tenet_contracts::{
    CheckEntry,
    Clause,
    Exam,
    Receipt,
    ReceiptEntry,
    ReceiptSchema,
    SettledBy,
    Source,
    hash_bytes,
    hash_cases,
    hash_set,
    hash_text,
    is_entry_current,
    read_cases,
    read_receipt,
    read_settled_by,
    render_receipt,
    write_cases,
    write_receipt,
};

const FOLDER: &str = "packages/billing/.contracts/refunds";

const ID: &str = "a-refund-never-exceeds-its-charge";

const RECEIPT: &str = include_str!("../examples/receipt.json");

const CASES: &str = include_str!("../examples/cases.json");

/// A file of the tree that the example cases file names.
const TREE_FILE: &str = "cases/a-refund-never-exceeds-its-charge/strict-null/src/refunds.ts";

/// The cases hash of the example cases file and its one tree file.
fn compute_cases_hash(tree_text: &str) -> String {
    hash_set(&BTreeMap::from([
        (format!("cases/{ID}.json"), hash_bytes(CASES.as_bytes())),
        (TREE_FILE.to_owned(), hash_bytes(tree_text.as_bytes())),
    ]))
}

fn build_clause(sentence: &str) -> Clause {
    Clause {
        id: ID.to_owned(),
        line: 10,
        prose: String::new(),
        sentence: sentence.to_owned(),
        source: Source::Observed {},
    }
}

/// A contract folder with one check file and one cases file, and a receipt entry that matches.
fn write_contract(root: &Path) -> Result<ReceiptEntry, io::Error> {
    let assets = root.join(FOLDER).join("assets");
    fs::create_dir_all(assets.join("checks"))?;
    fs::create_dir_all(assets.join("cases"))?;
    fs::create_dir_all(assets.join(TREE_FILE).parent().unwrap_or(&assets))?;
    fs::write(assets.join("checks/cap.test.mjs"), "test\r\n")?;
    fs::write(assets.join(format!("cases/{ID}.json")), CASES)?;
    fs::write(assets.join(TREE_FILE), "floor\n")?;
    Ok(ReceiptEntry {
        checks: vec![CheckEntry {
            files: BTreeMap::from([("checks/cap.test.mjs".to_owned(), hash_bytes(b"test\r\n"))]),
            run: vec!["node".to_owned(), "assets/checks/cap.test.mjs".to_owned()],
        }],
        exam: Some(Exam {
            cases: compute_cases_hash("floor\n"),
            examiner: "openai/gpt-6.2-sol".to_owned(),
            keeper: "deepseek/deepseek-v4.1-flash-1017".to_owned(),
            has_passed: true,
            results: Vec::new(),
        }),
        sentence: hash_text("A refund never exceeds its charge."),
        settled_by: SettledBy::Script,
    })
}

/// Covers `contract-format: receipt-json-records-for-each-clause-its-checks-its-exam-result`.
#[test]
fn a_receipt_is_written_with_sorted_keys_and_a_final_newline_and_reads_back() {
    let receipt: Receipt = serde_json::from_str(RECEIPT).unwrap();
    let rendered = render_receipt(&receipt);
    assert!(rendered.ends_with("}\n"));
    let order = ["\"clauses\"", "\"contract\"", "\"pack\"", "\"schema\""];
    let positions: Vec<usize> = order
        .iter()
        .map(|key| rendered.find(key).unwrap())
        .collect();
    assert!(positions.is_sorted(), "{rendered:?}");
    let entry = ["\"checks\"", "\"exam\"", "\"sentence\"", "\"settled_by\""];
    let entry_positions: Vec<usize> = entry
        .iter()
        .map(|key| rendered.find(key).unwrap())
        .collect();
    assert!(entry_positions.is_sorted(), "{rendered:?}");
    let root = tempfile::tempdir().unwrap();
    assert_eq!(read_receipt(root.path(), FOLDER).unwrap(), None);
    write_receipt(root.path(), FOLDER, &receipt).unwrap();
    let path = root.path().join(FOLDER).join("assets/receipt.json");
    assert_eq!(fs::read_to_string(&path).unwrap(), rendered);
    assert_eq!(
        read_receipt(root.path(), FOLDER).unwrap(),
        Some(receipt.clone())
    );
    write_receipt(root.path(), FOLDER, &receipt).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        rendered,
        "the same receipt writes the same bytes"
    );
    assert_eq!(receipt.schema, ReceiptSchema::V1);
}

/// Covers `contract-format: receipt-json-records-for-each-clause-its-checks-its-exam-result`.
#[test]
fn a_receipt_entry_is_current_only_while_its_sentence_files_and_cases_match() {
    let root = tempfile::tempdir().unwrap();
    let entry = write_contract(root.path()).unwrap();
    let holds = build_clause("A refund never exceeds its charge.");
    assert!(is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap());
    let receipt = Receipt {
        clauses: BTreeMap::from([(ID.to_owned(), entry.clone())]),
        contract: "refunds".to_owned(),
        pack: None,
        schema: ReceiptSchema::V1,
    };
    assert_eq!(
        read_settled_by(root.path(), FOLDER, &holds, Some(&receipt)).unwrap(),
        SettledBy::Script
    );
    let reworded = build_clause("A refund never exceeds its charge by more than a cent.");
    assert!(!is_entry_current(root.path(), FOLDER, &reworded, &entry).unwrap());
    assert_eq!(
        read_settled_by(root.path(), FOLDER, &reworded, Some(&receipt)).unwrap(),
        SettledBy::None
    );
    assert_eq!(
        read_settled_by(root.path(), FOLDER, &holds, None).unwrap(),
        SettledBy::None
    );
    let assets = root.path().join(FOLDER).join("assets");
    fs::write(
        assets.join(format!("cases/{ID}.json")),
        CASES.replace("as-is", "as-it-is"),
    )
    .unwrap();
    assert!(!is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap());
    fs::write(assets.join(format!("cases/{ID}.json")), CASES).unwrap();
    fs::write(assets.join("checks/cap.test.mjs"), "changed\n").unwrap();
    assert!(!is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap());
    fs::remove_file(assets.join("checks/cap.test.mjs")).unwrap();
    assert!(!is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap());
}

/// Covers `contract-format: receipt-json-records-for-each-clause-its-checks-its-exam-result`.
///
/// Covers `contract-format: hashes-are-blake3-over-file-bytes-as-they-are-written-as-blake3`.
#[test]
fn a_receipt_entry_goes_stale_when_a_tree_file_a_new_check_file_or_a_line_ending_changes() {
    let root = tempfile::tempdir().unwrap();
    let entry = write_contract(root.path()).unwrap();
    let holds = build_clause("A refund never exceeds its charge.");
    let assets = root.path().join(FOLDER).join("assets");
    fs::write(assets.join(TREE_FILE), "ceil\n").unwrap();
    assert!(
        !is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap(),
        "a changed tree file makes it stale"
    );
    fs::write(assets.join(TREE_FILE), "floor\n").unwrap();
    fs::write(assets.join("checks/helper.mjs"), "helper\n").unwrap();
    assert!(
        !is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap(),
        "a check file the entry does not name makes it stale"
    );
    fs::remove_file(assets.join("checks/helper.mjs")).unwrap();
    assert!(is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap());
    fs::write(assets.join("checks/cap.test.mjs"), "test\n").unwrap();
    assert!(
        !is_entry_current(root.path(), FOLDER, &holds, &entry).unwrap(),
        "a line-ending change makes it stale"
    );
}

/// Covers `contract-format: a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or`.
#[test]
fn a_cases_file_is_read_hashed_and_checked_against_its_clause() {
    let root = tempfile::tempdir().unwrap();
    assert_eq!(read_cases(root.path(), FOLDER, ID).unwrap(), None);
    assert_eq!(hash_cases(root.path(), FOLDER, ID).unwrap(), None);
    let cases: tenet_contracts::Cases = serde_json::from_str(CASES).unwrap();
    write_cases(root.path(), FOLDER, &cases).unwrap();
    assert_eq!(read_cases(root.path(), FOLDER, ID).unwrap(), Some(cases));
    let path = root
        .path()
        .join(FOLDER)
        .join(format!("assets/cases/{ID}.json"));
    let written = fs::read(&path).unwrap();
    let alone_hashes = BTreeMap::from([(format!("cases/{ID}.json"), hash_bytes(&written))]);
    assert_eq!(
        hash_cases(root.path(), FOLDER, ID).unwrap(),
        Some(hash_set(&alone_hashes))
    );
    let other = root
        .path()
        .join(FOLDER)
        .join("assets/cases/another-clause.json");
    fs::write(&other, CASES).unwrap();
    let problem = read_cases(root.path(), FOLDER, "another-clause").unwrap_err();
    assert!(problem.message.contains(ID));
    fs::write(
        &path,
        "{\n  \"schema\": \"tenet.cases/1\",\n  \"clause\": 3\n}\n",
    )
    .unwrap();
    let malformed = read_cases(root.path(), FOLDER, ID).unwrap_err();
    assert_eq!(malformed.line, Some(3));
    assert_eq!(malformed.path, format!("{FOLDER}/assets/cases/{ID}.json"));
    assert!(!malformed.message.contains("at line"));
}

/// Covers `contract-format: everything-tenet-generates-for-a-contract-lives-in-that-contract`.
#[test]
fn everything_written_for_a_contract_lands_in_its_assets_folder() {
    let root = tempfile::tempdir().unwrap();
    let receipt: Receipt = serde_json::from_str(RECEIPT).unwrap();
    write_receipt(root.path(), FOLDER, &receipt).unwrap();
    write_cases(root.path(), FOLDER, &serde_json::from_str(CASES).unwrap()).unwrap();
    tenet_contracts::write_notes(root.path(), FOLDER, "## Scope\n\nA.\n").unwrap();
    let questions = serde_json::from_str(include_str!("../examples/questions.json")).unwrap();
    tenet_contracts::write_questions(root.path(), FOLDER, &questions).unwrap();
    let files = tenet_contracts::list_files(root.path(), &root.path().join(".tenet")).unwrap();
    assert_eq!(
        files,
        [
            format!("{FOLDER}/assets/cases/{ID}.json"),
            format!("{FOLDER}/assets/notes.md"),
            format!("{FOLDER}/assets/questions.json"),
            format!("{FOLDER}/assets/receipt.json"),
        ]
    );
}

/// Covers `packs: a-synced-contract-md-that-was-edited-by-hand-is-never-replaced`.
#[test]
fn a_pack_contract_follows_its_pack_only_while_its_document_hash_matches() {
    let document = "---\nname: t\ndescription: T.\ngoverns: \"**\"\npack: typescript@1\n---\n# T\n";
    let mut receipt: Receipt = serde_json::from_str(RECEIPT).unwrap();
    assert!(
        !tenet_contracts::is_pack_followed(&receipt, document),
        "no pack origin"
    );
    receipt.pack = Some(tenet_contracts::PackOrigin {
        document: hash_text(document),
        name: "typescript".to_owned(),
        version: "1".to_owned(),
    });
    assert!(tenet_contracts::is_pack_followed(&receipt, document));
    assert!(
        !tenet_contracts::is_pack_followed(&receipt, &document.replace('\n', "\r\n")),
        "line endings are not folded, so a CRLF copy is the project's own"
    );
    assert!(!tenet_contracts::is_pack_followed(
        &receipt,
        &format!("{document}\nEdited.\n")
    ));
}
