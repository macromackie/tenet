use std::path::Path;

use super::json_file::{build_asset_file, read_json, render_json, write_text};
use crate::{
    CHECKS_DIRECTORY,
    Clause,
    Problem,
    Receipt,
    ReceiptEntry,
    SettledBy,
    hash_assets,
    hash_cases,
    hash_text,
};

/// The path of a receipt under a contract's `assets/` folder.
pub const RECEIPT_FILE: &str = "receipt.json";

/// Tell whether a synced pack contract still follows its pack.
///
/// It does when its receipt records the pack and `document`, the `CONTRACT.md` on disk, has the
/// hash of the one the pack shipped. An edited copy is the project's own.
#[inline]
#[must_use]
pub fn is_pack_followed(receipt: &Receipt, document: &str) -> bool {
    receipt
        .pack
        .as_ref()
        .is_some_and(|origin| origin.document == hash_text(document))
}

/// Tell whether a clause's receipt entry still matches the files on disk.
///
/// Its `sentence` hash, its exam's `cases` hash and each check's `files` must match. `files` must
/// name every file under `assets/checks/` with its hash and nothing else.
///
/// `directory` is the contract folder, relative to `root` or absolute.
#[inline]
pub fn is_entry_current(
    root: &Path,
    directory: &str,
    clause: &Clause,
    entry: &ReceiptEntry,
) -> Result<bool, Problem> {
    if entry.sentence != hash_text(&clause.sentence) {
        return Ok(false);
    }

    let checks = hash_assets(root, directory, &[CHECKS_DIRECTORY.to_owned()])?;

    if entry.checks.iter().any(|check| check.files != checks) {
        return Ok(false);
    }

    if let Some(exam) = &entry.exam
        && hash_cases(root, directory, &clause.id)?.as_ref() != Some(&exam.cases)
    {
        return Ok(false);
    }

    Ok(true)
}

/// Read `assets/receipt.json` of the contract folder `directory`, or `None` when there is none.
#[inline]
pub fn read_receipt(root: &Path, directory: &str) -> Result<Option<Receipt>, Problem> {
    read_json(&build_asset_file(root, directory, RECEIPT_FILE))
}

/// The receipt as it is written: sorted keys, no timestamps and a final newline.
#[inline]
#[must_use]
pub fn render_receipt(receipt: &Receipt) -> String {
    render_json(receipt)
}

/// What settles a clause: its receipt entry's `settled_by` when the entry is current, else
/// `none`.
#[inline]
pub fn read_settled_by(
    root: &Path,
    directory: &str,
    clause: &Clause,
    receipt: Option<&Receipt>,
) -> Result<SettledBy, Problem> {
    let Some(entry) = receipt.and_then(|found| found.clauses.get(&clause.id)) else {
        return Ok(SettledBy::None);
    };

    if is_entry_current(root, directory, clause, entry)? {
        Ok(entry.settled_by)
    } else {
        Ok(SettledBy::None)
    }
}

/// Write `assets/receipt.json` of the contract folder `directory`.
#[inline]
pub fn write_receipt(root: &Path, directory: &str, receipt: &Receipt) -> Result<(), Problem> {
    write_text(
        &build_asset_file(root, directory, RECEIPT_FILE),
        &render_receipt(receipt),
    )
}
