//! `[[pack.exempt]]`: files that no contract from a pack governs, while the project's own
//! contracts govern them as before.

use core::error::Error;
use std::path::Path;

use tenet_contracts::{
    Loaded,
    PackOrigin,
    Receipt,
    ReceiptSchema,
    hash_text,
    is_pack_followed,
    parse_config,
    write_receipt,
};

use crate::projects::{ROOT_RULES, read_project, write};

/// The folder of the pack contract in the project.
const STYLE: &str = ".contracts/python-style";

/// A `tenet.toml` that exempts `tools/**` from every pack contract.
const PACK_EXEMPT: &str = "[pack]\nuse = [\"python@1\"]\n\n[[pack.exempt]]\npath = \
                           \"tools/**\"\nreason = \"Locked copies of released tools.\"\n";

/// A project with an own contract and a pack contract that both govern `tools/**` and `src/**`,
/// and a receipt that says the pack contract follows its pack.
fn write_project(root: &Path) -> Result<String, Box<dyn Error>> {
    let own = ROOT_RULES
        .replace("root-rules", "own-tools")
        .replace("  - \"**/*.ts\"", "  - \"tools/**\"\n  - \"src/**\"");
    write(root, ".contracts/own-tools/CONTRACT.md", &own);
    let style = own
        .replace("own-tools", "python-style")
        .replace("---\n\n#", "pack: python@1\n---\n\n#");
    write(root, &format!("{STYLE}/CONTRACT.md"), &style);
    let receipt = Receipt {
        clauses: [].into(),
        contract: "python-style".to_owned(),
        pack: Some(PackOrigin {
            document: hash_text(&style),
            name: "python".to_owned(),
            version: "1".to_owned(),
        }),
        schema: ReceiptSchema::V1,
    };
    write_receipt(root, STYLE, &receipt)?;
    write(root, "tools/lock.py", "x = 1\n");
    write(root, "tools/SHA256SUMS", "00  lock.py\n");
    write(root, "src/app.py", "y = 2\n");
    Ok(style)
}

/// The governed files of the contract `name`.
fn list_governed<'loaded>(loaded: &'loaded Loaded, name: &str) -> &'loaded [String] {
    loaded
        .contracts
        .iter()
        .find(|contract| contract.name == name)
        .map(|contract| contract.governed.as_slice())
        .unwrap_or_default()
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`: a
/// pack-exempt file is governed by no pack contract, and by the project's own as before.
#[test]
fn a_pack_exempt_file_leaves_the_pack_contract_and_stays_with_the_project_contract() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    let _style = write_project(path).unwrap();
    let plain = read_project(path, false, &parse_config("").unwrap()).unwrap();
    let all = ["src/app.py", "tools/SHA256SUMS", "tools/lock.py"];
    assert_eq!(list_governed(&plain, "python-style"), all);
    let loaded = read_project(path, false, &parse_config(PACK_EXEMPT).unwrap()).unwrap();
    assert_eq!(loaded.problems, []);
    assert_eq!(list_governed(&loaded, "python-style"), ["src/app.py"]);
    assert_eq!(list_governed(&loaded, "own-tools"), all);
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`: a
/// pack contract the project edited still came from its pack, so it loses the same files.
#[test]
fn a_pack_contract_the_project_edited_loses_the_same_files() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    let style = write_project(path).unwrap();
    let edited = format!("{style}\n## A project rule.\n\nObserved.\n");
    write(path, &format!("{STYLE}/CONTRACT.md"), &edited);
    let loaded = read_project(path, false, &parse_config(PACK_EXEMPT).unwrap()).unwrap();
    let contract = loaded
        .contracts
        .iter()
        .find(|contract| contract.name == "python-style")
        .unwrap();
    assert!(!is_pack_followed(
        contract.receipt.as_ref().unwrap(),
        &contract.document
    ));
    assert_eq!(contract.governed, ["src/app.py"]);
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
///
/// An entry with `contract` takes its files out of that one pack contract. Another pack contract
/// and the project's own still govern them.
#[test]
fn an_entry_with_a_contract_takes_the_file_out_of_that_contract_only() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    let style = write_project(path).unwrap();
    let names = style.replace("python-style", "python-names");
    write(path, ".contracts/python-names/CONTRACT.md", &names);
    let config = "[[pack.exempt]]\ncontract = \"python-style\"\npath = \"tools/lock.py\"\nreason \
                  = \"Locked.\"\n";
    let loaded = read_project(path, false, &parse_config(config).unwrap()).unwrap();
    assert_eq!(loaded.problems, []);
    let all = ["src/app.py", "tools/SHA256SUMS", "tools/lock.py"];
    assert_eq!(
        list_governed(&loaded, "python-style"),
        ["src/app.py", "tools/SHA256SUMS"]
    );
    assert_eq!(list_governed(&loaded, "python-names"), all);
    assert_eq!(list_governed(&loaded, "own-tools"), all);
}
