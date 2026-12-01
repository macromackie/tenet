use std::{fs, io, path::Path};

use super::json_file::{build_asset_file, read_json, render_json, write_text};
use crate::{CaseInput, Cases, Problem, hash_assets, hash_bytes, hash_set};

/// The folder of cases files under a contract's `assets/` folder.
pub const CASES_DIRECTORY: &str = "cases";

/// A tree names a folder inside `cases/`, so it has the `cases` segment and at least one more.
const TREE_SEGMENTS: usize = 2;

/// The hash a receipt's exam records as `cases`, or `None` when the clause has no cases file.
///
/// It is the set hash of `assets/cases/<clause id>.json` and of every file in the trees it names,
/// keyed by path under `assets/`. A file that does not parse names no trees; the exam refuses it
/// elsewhere.
#[inline]
pub fn hash_cases(root: &Path, directory: &str, clause: &str) -> Result<Option<String>, Problem> {
    let name = build_cases_path(clause);
    let file = build_asset_file(root, directory, &name);
    let bytes = match fs::read(&file.disk) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(Problem::from_io(&file.shown, &error)),
    };
    let folders: Vec<String> = serde_json::from_slice::<Cases>(&bytes)
        .map(|cases| {
            cases
                .cases
                .iter()
                .filter_map(|case| {
                    match &case.input {
                        CaseInput::Tree(tree) => find_tree_folder(tree),
                        CaseInput::Edits(_) => None,
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let mut hashes = hash_assets(root, directory, &folders)?;
    drop(hashes.insert(name, hash_bytes(&bytes)));
    Ok(Some(hash_set(&hashes)))
}

/// A tree's folder under `assets/`: its segments without empty and `.` ones, or `None` when it
/// does not name a folder under `cases/` or climbs with `..`, which the runner refuses.
fn find_tree_folder(tree: &str) -> Option<String> {
    let segments: Vec<&str> = tree
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect();
    let is_in_cases = segments.len() >= TREE_SEGMENTS && segments.first() == Some(&CASES_DIRECTORY);
    (is_in_cases && !segments.contains(&"..")).then(|| segments.join("/"))
}

/// Read `assets/cases/<clause id>.json`, or `None` when there is none. A file whose `clause` is
/// another id is a problem.
#[inline]
pub fn read_cases(root: &Path, directory: &str, clause: &str) -> Result<Option<Cases>, Problem> {
    let file = build_asset_file(root, directory, &build_cases_path(clause));
    let cases: Option<Cases> = read_json(&file)?;

    if let Some(found) = cases.as_ref().filter(|found| found.clause != clause) {
        return Err(Problem::new(
            &file.shown,
            format!(
                "the cases file names the clause {:?}, not {clause:?}",
                found.clause
            ),
        ));
    }

    Ok(cases)
}

/// Write `assets/cases/<clause id>.json` with sorted keys and a final newline.
#[inline]
pub fn write_cases(root: &Path, directory: &str, cases: &Cases) -> Result<(), Problem> {
    let file = build_asset_file(root, directory, &build_cases_path(&cases.clause));
    write_text(&file, &render_json(cases))
}

fn build_cases_path(clause: &str) -> String {
    format!("{CASES_DIRECTORY}/{clause}.json")
}
