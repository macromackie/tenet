use alloc::collections::BTreeMap;

use serde::de::DeserializeOwned;
use tenet_contracts::{
    ASSETS_DIRECTORY,
    CASES_DIRECTORY,
    CONTRACT_FILE,
    CaseInput,
    Cases,
    Governs,
    Problem,
    RECEIPT_FILE,
    Receipt,
    Source,
    parse_document,
};

/// One contract as a pack ships it.
///
/// `assets` maps each check, cases and tree file, relative to `assets/`, to the bytes the pack
/// ships, so sync writes them as they are and their hashes match the shipped receipt. `cases`
/// holds the parsed cases files, and `receipt` the shipped receipt, if any.
#[derive(Clone, Debug)]
pub(crate) struct PackContract {
    pub assets: BTreeMap<String, Vec<u8>>,
    pub cases: Vec<Cases>,
    pub document: String,
    pub governs: Governs,
    pub name: String,
    pub receipt: Option<Receipt>,
}

/// The path segments that a tree path may not hold: an empty one, `.` and `..`.
const RESERVED_SEGMENTS: &[&str] = &["", ".", ".."];

/// The files of one contract folder before they are checked, by path inside the folder.
pub(crate) struct RawContract {
    pub files: BTreeMap<String, Vec<u8>>,
    pub name: String,
    pub path: String,
}

/// Check one contract folder of a pack and split its files into the document, cases, receipt
/// and copied assets.
pub(crate) fn read_contract(raw: RawContract) -> Result<PackContract, Problem> {
    let document_path = format!("{}/{CONTRACT_FILE}", raw.path);
    let bytes = raw.files.get(CONTRACT_FILE).ok_or_else(|| {
        Problem::new(&document_path, "the contract has no CONTRACT.md".to_owned())
    })?;
    let document = decode_utf8(&document_path, bytes)?;
    let parsed = parse_document(&document_path, &document)?;

    if parsed.pack.is_some() {
        return Err(Problem::new(
            &document_path,
            "a pack contract has no `pack` key; sync writes it".to_owned(),
        ));
    }

    if let Some(clause) = parsed
        .clauses
        .iter()
        .find(|clause| clause.source != Source::Pack {})
    {
        return Err(Problem::new(
            &document_path,
            "every clause of a pack contract has the source line `Pack.`".to_owned(),
        )
        .with_location(clause.line, None));
    }

    let governs = Governs::new(&parsed.governs)
        .map_err(|error| Problem::new(&document_path, error.to_string()))?;
    let ids: Vec<&str> = parsed
        .clauses
        .iter()
        .map(|clause| clause.id.as_str())
        .collect();
    let mut contract = PackContract {
        assets: BTreeMap::new(),
        cases: Vec::new(),
        document,
        governs,
        name: raw.name,
        receipt: None,
    };

    for (inside, file) in raw.files {
        let path = format!("{}/{inside}", raw.path);
        sort_asset(&mut contract, &ids, &path, &inside, file)?;
    }

    check_trees(&contract, &raw.path)?;
    Ok(contract)
}

/// Place one file of a contract folder: the receipt, a cases file, or a check or tree file.
fn sort_asset(
    contract: &mut PackContract,
    ids: &[&str],
    path: &str,
    inside: &str,
    bytes: Vec<u8>,
) -> Result<(), Problem> {
    if inside == CONTRACT_FILE {
        return Ok(());
    }

    let Some(asset) = inside
        .strip_prefix(ASSETS_DIRECTORY)
        .and_then(|rest| rest.strip_prefix('/'))
    else {
        return Err(build_outside_problem(path));
    };

    if asset == RECEIPT_FILE {
        let receipt: Receipt = parse_json(path, &bytes)?;

        if receipt.contract != contract.name || receipt.pack.is_some() {
            return Err(Problem::new(
                path,
                "a shipped receipt names its own contract and has no `pack` entry".to_owned(),
            ));
        }

        contract.receipt = Some(receipt);

        return Ok(());
    }

    let cases_id = asset
        .strip_prefix(CASES_DIRECTORY)
        .and_then(|rest| rest.strip_prefix('/'))
        .and_then(|rest| rest.strip_suffix(".json"))
        .filter(|rest| !rest.contains('/'));

    if let Some(id) = cases_id {
        let cases: Cases = parse_json(path, &bytes)?;

        if cases.clause != id || !ids.contains(&id) {
            return Err(Problem::new(
                path,
                format!("the cases file does not name a clause of the contract as {id:?}"),
            ));
        }

        contract.cases.push(cases);
        drop(contract.assets.insert(asset.to_owned(), bytes));

        return Ok(());
    }

    let owned = [CASES_DIRECTORY, "checks"].iter().any(|folder| {
        asset
            .strip_prefix(folder)
            .is_some_and(|rest| rest.starts_with('/'))
    });

    if !owned {
        return Err(build_outside_problem(path));
    }

    drop(contract.assets.insert(asset.to_owned(), bytes));
    Ok(())
}

/// Check that every tree case names a folder under `assets/cases/` that the contract ships.
fn check_trees(contract: &PackContract, folder: &str) -> Result<(), Problem> {
    for cases in &contract.cases {
        let path = format!(
            "{folder}/{ASSETS_DIRECTORY}/{CASES_DIRECTORY}/{}.json",
            cases.clause
        );

        for case in &cases.cases {
            let CaseInput::Tree(tree) = &case.input else {
                return Err(Problem::new(
                    &path,
                    format!("the case {:?} is not a tree case", case.name),
                ));
            };
            let plain = tree
                .strip_prefix(CASES_DIRECTORY)
                .and_then(|rest| rest.strip_prefix('/'))
                .is_some_and(|rest| {
                    rest.split('/')
                        .all(|part| !RESERVED_SEGMENTS.contains(&part))
                });
            let prefix = format!("{tree}/");

            if !plain {
                return Err(Problem::new(
                    &path,
                    format!(
                        "the case {:?} names the tree {tree:?}, which is not a folder under \
                         `cases/`",
                        case.name
                    ),
                ));
            }

            if !contract
                .assets
                .keys()
                .any(|asset| asset.starts_with(&prefix))
            {
                return Err(Problem::new(
                    &path,
                    format!("the case {:?} names the missing tree {tree:?}", case.name),
                ));
            }
        }
    }

    Ok(())
}

/// The problem of a file outside the folders a pack contract may hold.
fn build_outside_problem(path: &str) -> Problem {
    Problem::new(
        path,
        "a pack contract holds only CONTRACT.md, assets/checks/, assets/cases/ and \
         assets/receipt.json"
            .to_owned(),
    )
}

/// Parse a JSON file of a pack contract, with the location of the first error.
fn parse_json<Value>(path: &str, bytes: &[u8]) -> Result<Value, Problem>
where
    Value: DeserializeOwned,
{
    serde_json::from_slice(bytes).map_err(|error| {
        Problem::new(path, format!("the file is not valid: {error:#}"))
            .with_location(error.line().max(1), Some(error.column().max(1)))
    })
}

/// The bytes of a pack file as text.
pub(crate) fn decode_utf8(path: &str, bytes: &[u8]) -> Result<String, Problem> {
    String::from_utf8(bytes.to_vec())
        .map_err(|_error| Problem::new(path, "the file is not UTF-8 text".to_owned()))
}
