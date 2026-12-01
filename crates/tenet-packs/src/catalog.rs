use alloc::collections::{BTreeMap, BTreeSet};

use tenet_contracts::{Problem, Project};

use crate::{
    PackFile,
    PackSync,
    embedded::read_embedded_files,
    pack::{Pack, detect_packs, read_pack},
    sync::sync_catalog,
};

/// A set of packs, checked and sorted by name: the packs this binary carries, or any other set of
/// pack files.
#[derive(Clone, Debug)]
pub struct Catalog {
    packs: Vec<Pack>,
}

impl Catalog {
    /// The packs that apply to a project with these files, as `use` names them, sorted.
    #[inline]
    #[must_use]
    pub fn detect(&self, files: &[String]) -> Vec<String> {
        detect_packs(&self.packs, files)
    }

    /// Read and check packs from their files, whose paths start with the pack's folder name, such
    /// as `typescript/pack.toml`. A malformed pack, or a contract name that two packs ship, is a
    /// problem.
    #[inline]
    pub fn new(files: Vec<PackFile>) -> Result<Self, Problem> {
        let mut folders: BTreeMap<String, Vec<PackFile>> = BTreeMap::new();

        for file in files {
            let folder = file
                .path
                .split_once('/')
                .map(|(folder, _)| folder.to_owned())
                .ok_or_else(|| {
                    Problem::new(
                        &file.path,
                        "a pack file lies outside a pack folder".to_owned(),
                    )
                })?;
            folders.entry(folder).or_default().push(file);
        }

        let mut packs = Vec::new();
        let mut names = BTreeSet::new();

        for (folder, pack_files) in folders {
            let pack = read_pack(&folder, &pack_files)?;

            if let Some(contract) = pack
                .contracts
                .iter()
                .find(|contract| !names.insert(contract.name.clone()))
            {
                return Err(Problem::new(
                    &folder,
                    format!(
                        "the contract name {:?} is shipped by two packs",
                        contract.name
                    ),
                ));
            }

            packs.push(pack);
        }

        Ok(Self { packs })
    }

    /// The packs that this binary carries.
    #[inline]
    pub fn read_embedded() -> Result<Self, Problem> {
        Self::new(read_embedded_files()?)
    }

    /// Sync the packs of this catalog into the project, as [`sync_packs`] does with the packs
    /// this binary carries.
    #[inline]
    pub fn sync(&self, project: &Project, files: &[String]) -> Result<PackSync, Problem> {
        sync_catalog(&self.packs, project, files)
    }
}

/// Sync the packs this binary carries into the project.
///
/// `files` is the project's file inventory, relative to its root. Each contract of a used pack
/// whose `governs` matches at least one file lands in the root `.contracts/` folder with
/// `pack: <name>@<version>` in its frontmatter. A contract edited by hand is kept as it is. One
/// that no longer applies, or that its pack dropped, is removed when unedited. When `tenet.toml`
/// is missing or has no `[pack]` table, sync adds that table with every pack that applies, at the
/// end of the file, and changes nothing else in it. `use = []` uses no pack.
#[inline]
pub fn sync_packs(project: &Project, files: &[String]) -> Result<PackSync, Problem> {
    Catalog::read_embedded()?.sync(project, files)
}
