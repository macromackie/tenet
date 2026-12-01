use alloc::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use tenet_contracts::{
    CASES_DIRECTORY,
    CONFIG_FILE,
    Contract,
    Exemptions,
    FileChange,
    PackConfig,
    PackOrigin,
    Problem,
    Project,
    Receipt,
    ReceiptSchema,
    has_contract,
    hash_text,
    is_pack_followed,
    list_assets,
    list_governed_files,
    read_config,
    read_contracts,
    read_receipt,
    remove_asset,
    remove_contract,
    write_asset,
    write_pack_document,
    write_receipt,
};

use crate::{
    ConfigChange,
    pack::{Pack, detect_packs, resolve_used_packs},
    pack_contract::PackContract,
    pack_table::write_pack_table,
};

/// The folder of a contract's assets that holds its checks.
const CHECKS_DIRECTORY: &str = "checks";

/// What one sync did, by contract name. Every list is sorted.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct PackSync {
    /// Contracts written into the project for the first time.
    pub added: Vec<String>,
    /// What sync did to `tenet.toml`.
    pub config: ConfigChange,
    /// The packs written into a new `[pack]` table of `tenet.toml`, when it had none.
    pub configured: Vec<String>,
    /// Pack contracts that sync left alone because the project owns them: a `CONTRACT.md`
    /// edited by hand, so it no longer follows the pack, or a folder or name the project already
    /// uses.
    pub kept: Vec<String>,
    /// Unedited contracts that no longer apply or that their pack dropped.
    pub removed: Vec<Removed>,
    /// Contracts whose shipped files changed and were replaced.
    pub updated: Vec<String>,
}

/// One removed contract.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Removed {
    /// The contract's name.
    pub name: String,
    /// The folder that stays because its `notes.md` has content.
    pub notes: Option<String>,
}

/// Sync `packs` into the project, as [`crate::sync_packs`] describes.
pub(crate) fn sync_catalog(
    packs: &[Pack],
    project: &Project,
    files: &[String],
) -> Result<PackSync, Problem> {
    let config = read_config(&project.root)?;
    let exempt =
        Exemptions::new(&config).map_err(|error| Problem::new(CONFIG_FILE, error.to_string()))?;
    let mut sync = PackSync::default();
    let table = config.pack.unwrap_or_default();
    let chosen = choose_packs(packs, project, &table, &exempt, files, &mut sync)?;
    let loaded = read_contracts(project, &exempt)?;
    let mut wanted_names = BTreeSet::new();

    for pack in chosen {
        for contract in &pack.contracts {
            let named = Some(contract.name.as_str());

            if list_governed_files("", &contract.governs, &exempt, named, files).is_empty() {
                continue;
            }

            let _new: bool = wanted_names.insert(contract.name.clone());
            place(project, &loaded.contracts, pack, contract, &mut sync)?;
        }
    }

    for contract in &loaded.contracts {
        let at_root = contract.directory == project.build_contract_directory("", &contract.name);

        if contract.pack.is_none() || !at_root || wanted_names.contains(&contract.name) {
            continue;
        }

        if is_followed(contract) {
            sync.removed
                .push(remove_pack_contract(&project.root, contract)?);
        } else {
            sync.kept.push(contract.name.clone());
        }
    }

    sync.added.sort();
    sync.kept.sort();
    sync.updated.sort();
    sync.removed
        .sort_by(|left, right| left.name.cmp(&right.name));
    Ok(sync)
}

/// The packs that `use` names, or for a project that has not chosen its packs yet, every pack
/// that applies to the files that pack contracts may govern.
///
/// The detected packs are written as `use` unless contracts are private, which writes nothing to
/// the tree. A `[[pack.exempt]]` entry that names no contract of these packs is a problem, found
/// before anything is written.
fn choose_packs<'packs>(
    packs: &'packs [Pack],
    project: &Project,
    table: &PackConfig,
    exempt: &Exemptions,
    files: &[String],
    sync: &mut PackSync,
) -> Result<Vec<&'packs Pack>, Problem> {
    let uses = table.uses.clone().unwrap_or_else(|| {
        let open: Vec<String> = files
            .iter()
            .filter(|file| !exempt.is_pack_exempt(file))
            .cloned()
            .collect();
        detect_packs(packs, &open)
    });
    let chosen = resolve_used_packs(packs, &uses, &table.exempt)?;

    if table.uses.is_none() && !project.is_private && !uses.is_empty() {
        sync.config = write_pack_table(&project.root, &uses)?;
        sync.configured.clone_from(&uses);
    }

    Ok(chosen)
}

/// Tell whether a contract on disk still follows its pack: its receipt records the hash of the
/// document the pack shipped, and the document is unchanged.
fn is_followed(contract: &Contract) -> bool {
    contract
        .receipt
        .as_ref()
        .is_some_and(|receipt| is_pack_followed(receipt, &contract.document))
}

/// Add, update or keep one pack contract that applies.
fn place(
    project: &Project,
    existing: &[Contract],
    pack: &Pack,
    contract: &PackContract,
    sync: &mut PackSync,
) -> Result<(), Problem> {
    let directory = project.build_contract_directory("", &contract.name);
    let name = contract.name.clone();

    match existing.iter().find(|found| found.name == contract.name) {
        Some(found) if found.directory != directory || !is_followed(found) => sync.kept.push(name),
        Some(_) => {
            if write_contract(&project.root, &directory, pack, contract)? == FileChange::Changed {
                sync.updated.push(name);
            }
        },
        None if has_contract(&project.root, &directory) => {
            sync.kept.push(name);
        },
        None => {
            let _change: FileChange = write_contract(&project.root, &directory, pack, contract)?;
            sync.added.push(name);
        },
    }

    Ok(())
}

/// Write the pack's files into the contract folder `directory`, and say whether any file changed.
///
/// That is `CONTRACT.md`, checks, cases and receipt. Checks and cases are written byte for byte
/// as the pack ships them, so the shipped receipt's hashes match them. Checks and cases the pack
/// no longer ships are removed. `notes.md` and `questions.json` are never touched.
fn write_contract(
    root: &Path,
    directory: &str,
    pack: &Pack,
    contract: &PackContract,
) -> Result<FileChange, Problem> {
    let document = write_pack_document(
        root,
        directory,
        &contract.document,
        &pack.format_reference(),
    )?;
    let mut changes = Vec::new();

    if document.has_changed {
        changes.push(FileChange::Changed);
    }

    for (asset, bytes) in &contract.assets {
        changes.push(write_asset(root, directory, asset, bytes)?);
    }

    changes.push(remove_stale(root, directory, contract)?);
    let receipt = Receipt {
        pack: Some(PackOrigin {
            document: hash_text(&document.text),
            name: pack.name.clone(),
            version: pack.version.clone(),
        }),
        ..contract.receipt.clone().unwrap_or_else(|| {
            Receipt {
                clauses: BTreeMap::default(),
                contract: contract.name.clone(),
                pack: None,
                schema: ReceiptSchema::V1,
            }
        })
    };

    if !matches!(read_receipt(root, directory), Ok(Some(found)) if found == receipt) {
        write_receipt(root, directory, &receipt)?;
        changes.push(FileChange::Changed);
    }

    Ok(combine_changes(&changes))
}

/// Remove each file under `assets/checks/` and `assets/cases/` that the pack does not ship.
fn remove_stale(
    root: &Path,
    directory: &str,
    contract: &PackContract,
) -> Result<FileChange, Problem> {
    let mut changes = Vec::new();

    for folder in [CHECKS_DIRECTORY, CASES_DIRECTORY] {
        for asset in list_assets(root, directory, folder)? {
            if !contract.assets.contains_key(&asset) {
                changes.push(remove_asset(root, directory, &asset)?);
            }
        }
    }

    Ok(combine_changes(&changes))
}

/// `Changed` when any of `changes` is, else `Unchanged`.
fn combine_changes(changes: &[FileChange]) -> FileChange {
    if changes.contains(&FileChange::Changed) {
        FileChange::Changed
    } else {
        FileChange::Unchanged
    }
}

/// Remove an unedited pack contract, keeping its notes when they have content.
fn remove_pack_contract(root: &Path, contract: &Contract) -> Result<Removed, Problem> {
    let has_notes = contract
        .notes
        .as_deref()
        .is_some_and(|notes| !notes.trim().is_empty());
    remove_contract(root, &contract.directory, has_notes)?;
    Ok(Removed {
        name: contract.name.clone(),
        notes: has_notes.then(|| contract.directory.clone()),
    })
}
