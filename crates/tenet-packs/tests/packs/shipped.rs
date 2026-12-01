//! The packs this binary carries, synced into a fresh project: every receipt entry they ship is
//! current there, by the rules of the contract format, and no clause held back reaches it.

use alloc::collections::BTreeSet;
use core::error::Error;
use std::{
    fs,
    path::{Path, PathBuf},
};

use tempfile::TempDir;
use tenet_contracts::{
    Config,
    Exemptions,
    Loaded,
    Project,
    StateDirectory,
    is_entry_current,
    is_pack_followed,
    read_contracts,
};
use tenet_packs::sync_packs;

/// A test step that may fail.
type Outcome<Value> = Result<Value, Box<dyn Error>>;

/// The shipped pack contracts: their names, the files of every case tree they ship, relative to
/// the tree, and how many receipt entries they ship.
struct Shipped {
    entries: usize,
    files: BTreeSet<String>,
    names: BTreeSet<String>,
}

/// The packs folder of the repository, which the build embeds.
fn find_packs_folder() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packs")
}

/// The folders directly under `folder`, sorted. A missing folder has none.
fn list_folders(folder: &Path) -> Outcome<Vec<PathBuf>> {
    let mut found = Vec::new();

    if !folder.is_dir() {
        return Ok(found);
    }

    for entry in fs::read_dir(folder)? {
        let path = entry?.path();

        if path.is_dir() {
            found.push(path);
        }
    }

    found.sort();
    Ok(found)
}

/// The packs under the packs folder: each folder with a `pack.toml`.
fn list_packs() -> Outcome<Vec<PathBuf>> {
    let mut packs = list_folders(&find_packs_folder())?;
    packs.retain(|pack| pack.join("pack.toml").is_file());
    Ok(packs)
}

/// The name of the last segment of `path`.
fn read_name(path: &Path) -> Outcome<String> {
    let name = path
        .file_name()
        .and_then(|found| found.to_str())
        .ok_or("a folder name is not UTF-8")?;
    Ok(name.to_owned())
}

/// Add every file under `folder` to `files`, relative to `base`, with `/` separators.
fn collect_files(base: &Path, folder: &Path, files: &mut BTreeSet<String>) -> Outcome<()> {
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();

        if path.is_dir() {
            collect_files(base, &path, files)?;
            continue;
        }

        let relative = path
            .strip_prefix(base)?
            .to_str()
            .ok_or("a path is not UTF-8")?;
        let posix = relative.replace('\\', "/");

        // A tree about contracts holds its own `.contracts/`, which is not a project file here.
        if !posix.split('/').any(|segment| segment == ".contracts") {
            let _new: bool = files.insert(posix);
        }
    }

    Ok(())
}

/// The number of clause entries in the receipt of `contract`, or zero when it ships none.
fn count_entries(contract: &Path) -> Outcome<usize> {
    let receipt = contract.join("assets/receipt.json");

    if !receipt.is_file() {
        return Ok(0);
    }

    let value: serde_json::Value = serde_json::from_str(&fs::read_to_string(&receipt)?)?;
    let clauses = value.get("clauses").and_then(serde_json::Value::as_object);
    Ok(clauses.map_or(0, serde_json::Map::len))
}

/// Add the files of every case tree that `contract` ships to `files`, relative to the tree.
fn collect_case_files(contract: &Path, files: &mut BTreeSet<String>) -> Outcome<()> {
    for clause in list_folders(&contract.join("assets/cases"))? {
        for tree in list_folders(&clause)? {
            collect_files(&tree, &tree, files)?;
        }
    }

    Ok(())
}

/// Read the shipped pack contracts. A project with their case files is one every pack contract
/// applies to.
fn read_shipped() -> Outcome<Shipped> {
    let mut shipped = Shipped {
        entries: 0,
        files: BTreeSet::new(),
        names: BTreeSet::new(),
    };

    for pack in list_packs()? {
        for contract in list_folders(&pack.join("contracts"))? {
            let _new: bool = shipped.names.insert(read_name(&contract)?);
            shipped.entries = shipped.entries.saturating_add(count_entries(&contract)?);
            collect_case_files(&contract, &mut shipped.files)?;
        }
    }

    Ok(shipped)
}

/// List every clause held back under `<pack>/held/<contract>/<clause id>/`, as the contract
/// name and the clause id.
fn list_held_clauses() -> Outcome<Vec<(String, String)>> {
    let mut held = Vec::new();

    for pack in list_packs()? {
        for contract in list_folders(&pack.join("held"))? {
            for clause in list_folders(&contract)? {
                held.push((read_name(&contract)?, read_name(&clause)?));
            }
        }
    }

    Ok(held)
}

/// Sync the embedded packs into a fresh project that holds every shipped case file, and load
/// its contracts. The names of the contracts that sync added come last.
fn sync_shipped(shipped: &Shipped) -> Outcome<(TempDir, Loaded, BTreeSet<String>)> {
    let temp = TempDir::new()?;

    for file in &shipped.files {
        let path = temp.path().join(file);
        fs::create_dir_all(path.parent().ok_or("a case file has no folder")?)?;
        fs::write(&path, "")?;
    }

    let project = Project {
        is_private: false,
        root: temp.path().to_path_buf(),
        state: StateDirectory::resolve(temp.path(), None),
    };
    let inventory: Vec<String> = shipped.files.iter().cloned().collect();
    let sync = sync_packs(&project, &inventory)?;
    let added_names: BTreeSet<String> = sync.added.into_iter().collect();
    let loaded = read_contracts(&project, &Exemptions::new(&Config::default())?)?;
    Ok((temp, loaded, added_names))
}

/// Covers `packs: every-clause-in-a-shipped-pack-passes-its-own-exam` and
/// `packs: a-pack-is-a-folder-with-pack-toml-and-a-contracts-folder-of`.
#[test]
fn every_receipt_entry_a_pack_ships_is_current_in_a_project_straight_after_sync() {
    let shipped = read_shipped().unwrap();
    let (temp, loaded, added_names) = sync_shipped(&shipped).unwrap();
    assert_eq!(
        added_names, shipped.names,
        "every pack contract applies to the case files"
    );
    assert!(loaded.problems.is_empty(), "{:?}", loaded.problems);
    let mut checked = 0_usize;

    for contract in &loaded.contracts {
        let receipt = contract.receipt.as_ref().unwrap();
        assert!(
            is_pack_followed(receipt, &contract.document),
            "{:?}",
            contract.name
        );

        for clause in &contract.clauses {
            let Some(entry) = receipt.clauses.get(&clause.id) else {
                continue;
            };
            let current =
                is_entry_current(temp.path(), &contract.directory, clause, entry).unwrap();
            assert!(
                current,
                "{:?}: {:?} is not current",
                contract.name, clause.id
            );
            checked = checked.saturating_add(1);
        }
    }

    assert_eq!(
        checked, shipped.entries,
        "every shipped entry names a clause"
    );
}

/// Covers `packs: packs-are-embedded-in-the-tenet-binary`.
///
/// Also `packs: every-clause-in-a-shipped-pack-passes-its-own-exam`: the build embeds no clause
/// from a pack's `held/` folder, so none of them reaches a synced project.
#[test]
fn no_clause_held_back_from_a_pack_is_synced() {
    let held = list_held_clauses().unwrap();
    assert!(!held.is_empty(), "the packs hold clauses back");
    let shipped = read_shipped().unwrap();
    let (temp, loaded, _added_names) = sync_shipped(&shipped).unwrap();

    for (contract_name, clause_id) in &held {
        let Some(contract) = loaded
            .contracts
            .iter()
            .find(|found| found.name == *contract_name)
        else {
            continue;
        };
        assert!(
            contract
                .clauses
                .iter()
                .all(|clause| clause.id != *clause_id),
            "{contract_name:?} carries the held clause {clause_id:?}"
        );
        let cases = temp
            .path()
            .join(&contract.directory)
            .join(format!("assets/cases/{clause_id}.json"));
        assert!(!cases.exists(), "{cases:?} was synced");
        let receipt = contract.receipt.as_ref().unwrap();
        assert!(
            !receipt.clauses.contains_key(clause_id),
            "{contract_name:?} ships an entry for {clause_id:?}"
        );
    }
}
