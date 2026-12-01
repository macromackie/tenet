use alloc::collections::BTreeMap;

use serde::Deserialize;
use tenet_contracts::{CONFIG_FILE, Governs, PackExempt, Problem, is_name};

use crate::{
    PackFile,
    pack_contract::{PackContract, RawContract, decode_utf8, read_contract},
};

/// The file at the root of a pack folder that names and describes the pack.
const MANIFEST_FILE: &str = "pack.toml";

/// The folder of a pack that holds its contract folders.
const CONTRACTS_FOLDER: &str = "contracts";

/// The folder of a pack that holds the helpers its checks share.
const LIB_FOLDER: &str = "lib";

/// Where each contract with checks gets its copy of the pack's `lib/`, inside its folder.
const LIB_COPY: &str = "assets/checks/lib";

/// One pack: its manifest, its compiled `detect` globs and its contracts, sorted by name.
#[derive(Clone, Debug)]
pub(crate) struct Pack {
    pub contracts: Vec<PackContract>,
    pub detect: Governs,
    pub name: String,
    pub version: String,
}

/// `pack.toml` as it is written.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    description: String,
    detect: Vec<String>,
    name: String,
    version: String,
}

impl Pack {
    /// The pack as `use` and the `pack` frontmatter key name it: `<name>@<version>`.
    pub(crate) fn format_reference(&self) -> String {
        format!("{}@{}", self.name, self.version)
    }

    /// Tell whether the pack applies to a project with these files: any `detect` glob matches.
    pub(crate) fn is_applicable(&self, files: &[String]) -> bool {
        files.iter().any(|file| self.detect.is_match(file))
    }
}

/// The pack that `reference`, written `<name>@<major version>`, names. A pack or version
/// that `packs` does not carry is a problem that names the versions it has.
pub(crate) fn resolve_pack<'packs>(
    packs: &'packs [Pack],
    reference: &str,
) -> Result<&'packs Pack, Problem> {
    let carried: Vec<String> = packs.iter().map(Pack::format_reference).collect();
    let (name, version) = reference.split_once('@').ok_or_else(|| {
        Problem::new(
            CONFIG_FILE,
            format!("the pack {reference:?} is not written `<pack>@<version>`"),
        )
    })?;
    let Some(pack) = packs.iter().find(|pack| pack.name == name) else {
        return Err(Problem::new(
            CONFIG_FILE,
            format!("there is no pack {name:?}; this binary carries {carried:?}"),
        ));
    };

    if pack.version != version {
        return Err(Problem::new(
            CONFIG_FILE,
            format!(
                "the pack {name:?} has no version {version:?}; this binary carries {:?}",
                pack.format_reference()
            ),
        )
        .with_help("Change `use` in tenet.toml to a version this binary carries."));
    }

    Ok(pack)
}

/// The packs of `packs` that apply to a project with these files, as `use` names them.
pub(crate) fn detect_packs(packs: &[Pack], files: &[String]) -> Vec<String> {
    packs
        .iter()
        .filter(|pack| pack.is_applicable(files))
        .map(Pack::format_reference)
        .collect()
}

/// The packs that `uses` names, each resolved as [`resolve_pack`] does.
///
/// A `[[pack.exempt]]` entry whose `contract` names no contract of these packs is a problem that
/// names the entry. A named contract that governs no file once its entries take theirs out is
/// still a contract of these packs, so the entry stays valid while that contract is not synced.
pub(crate) fn resolve_used_packs<'packs>(
    packs: &'packs [Pack],
    uses: &[String],
    exempt: &[PackExempt],
) -> Result<Vec<&'packs Pack>, Problem> {
    let resolved = uses
        .iter()
        .map(|reference| resolve_pack(packs, reference))
        .collect::<Result<Vec<_>, _>>()?;
    let unknown = exempt.iter().find_map(|entry| {
        let name = entry.contract.as_deref()?;
        let is_shipped = resolved
            .iter()
            .any(|pack| pack.contracts.iter().any(|contract| contract.name == name));
        (!is_shipped).then_some((entry, name))
    });

    match unknown {
        Some((entry, name)) => {
            Err(Problem::new(
                CONFIG_FILE,
                format!(
                    "the [[pack.exempt]] entry for {:?} names the contract {name:?}, which no \
                     pack in `use` ships",
                    entry.path
                ),
            )
            .with_help("Name a contract of a pack in `use`, or remove `contract` from the entry."))
        },
        None => Ok(resolved),
    }
}

/// Read one pack from its files, whose paths start with `<folder>/`, and check every file.
pub(crate) fn read_pack(folder: &str, files: &[PackFile]) -> Result<Pack, Problem> {
    let manifest_path = format!("{folder}/{MANIFEST_FILE}");
    let manifest_file = files
        .iter()
        .find(|file| file.path == manifest_path)
        .ok_or_else(|| Problem::new(&manifest_path, "the pack has no pack.toml".to_owned()))?;
    let manifest: Manifest =
        toml::from_str(&decode_utf8(&manifest_file.path, &manifest_file.bytes)?)
            .map_err(|error| Problem::new(&manifest_path, error.message().trim().to_owned()))?;
    check_manifest(&manifest_path, folder, &manifest)?;
    let detect = Governs::new(&manifest.detect)
        .map_err(|error| Problem::new(&manifest_path, format!("`detect`: {error:#}")))?;
    let mut contracts = Vec::new();

    for raw in group_contracts(folder, files, &manifest_path)? {
        contracts.push(read_contract(raw)?);
    }

    Ok(Pack {
        contracts,
        detect,
        name: manifest.name,
        version: manifest.version,
    })
}

/// Check that the manifest names the pack after its folder, with a major version number and a
/// one-line description.
fn check_manifest(path: &str, folder: &str, manifest: &Manifest) -> Result<(), Problem> {
    if manifest.name != folder || !is_name(&manifest.name) {
        return Err(Problem::new(
            path,
            format!(
                "the pack name {:?} is not the lower-case kebab name of its folder {folder:?}",
                manifest.name
            ),
        ));
    }

    if manifest.version.is_empty() || !manifest.version.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(Problem::new(
            path,
            format!(
                "the version {:?} is not a major version number",
                manifest.version
            ),
        ));
    }

    if manifest.description.trim().is_empty() || manifest.description.contains('\n') {
        return Err(Problem::new(
            path,
            "the description is not one line of text".to_owned(),
        ));
    }

    Ok(())
}

/// Sort the files under `<folder>/contracts/` into contract folders, with the pack's `lib/`.
///
/// Any other file of the pack folder, besides `pack.toml`, is a problem.
fn group_contracts(
    folder: &str,
    files: &[PackFile],
    manifest_path: &str,
) -> Result<Vec<RawContract>, Problem> {
    let prefix = format!("{folder}/{CONTRACTS_FOLDER}/");
    let lib_prefix = format!("{folder}/{LIB_FOLDER}/");
    let mut contracts: BTreeMap<String, RawContract> = BTreeMap::new();
    let mut lib_files = BTreeMap::new();

    for file in files.iter().filter(|file| file.path != manifest_path) {
        if let Some(helper) = file.path.strip_prefix(&lib_prefix) {
            drop(lib_files.insert(helper.to_owned(), file.bytes.clone()));
            continue;
        }

        let (name, inside) = file
            .path
            .strip_prefix(&prefix)
            .and_then(|rest| rest.split_once('/'))
            .ok_or_else(|| {
                Problem::new(
                    &file.path,
                    "a pack holds only pack.toml, lib/ and contract folders under contracts/"
                        .to_owned(),
                )
            })?;
        let entry = contracts.entry(name.to_owned()).or_insert_with(|| {
            RawContract {
                files: BTreeMap::new(),
                name: name.to_owned(),
                path: format!("{prefix}{name}"),
            }
        });
        drop(entry.files.insert(inside.to_owned(), file.bytes.clone()));
    }

    share_lib(&mut contracts, &lib_files, &lib_prefix)?;
    Ok(contracts.into_values().collect())
}

/// Copy the pack's `lib/` into `assets/checks/lib/` of each contract that has checks, so every
/// contract stands alone once synced.
///
/// A contract that carries its own copy while the pack has a `lib/` is a problem, so the pack
/// source holds one copy only.
fn share_lib(
    contracts: &mut BTreeMap<String, RawContract>,
    lib_files: &BTreeMap<String, Vec<u8>>,
    lib_prefix: &str,
) -> Result<(), Problem> {
    if lib_files.is_empty() {
        return Ok(());
    }

    let copy_prefix = format!("{LIB_COPY}/");

    for contract in contracts.values_mut() {
        if let Some(own) = contract
            .files
            .keys()
            .find(|inside| inside.starts_with(&copy_prefix))
        {
            let path = format!("{}/{own}", contract.path);

            return Err(Problem::new(
                &path,
                format!("the pack shares {lib_prefix:?}, so a contract carries no copy of its own"),
            ));
        }

        if contract
            .files
            .keys()
            .any(|inside| inside.starts_with("assets/checks/"))
        {
            for (helper, bytes) in lib_files {
                drop(
                    contract
                        .files
                        .insert(format!("{copy_prefix}{helper}"), bytes.clone()),
                );
            }
        }
    }

    Ok(())
}
