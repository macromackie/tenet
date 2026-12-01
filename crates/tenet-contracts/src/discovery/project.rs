use alloc::collections::BTreeSet;
use core::mem;
use std::{
    fs,
    path::{Path, PathBuf},
};

use ignore::WalkBuilder;

use crate::{
    CONTRACT_FILE,
    CONTRACTS_DIRECTORY,
    Contract,
    DOCUMENT_BYTES,
    Exemptions,
    Governs,
    Problem,
    StateDirectory,
    list_files,
    list_governed_files,
    parse_document,
    read_notes,
    read_receipt,
};

/// Where contracts are read from: the project root, its state directory, and whether private
/// contracts under the state directory are read too.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Project {
    pub is_private: bool,
    pub root: PathBuf,
    pub state: StateDirectory,
}

/// What discovery found: every contract that loads, in order of scope depth, scope and name,
/// one located problem for each that does not, and the project's files.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Loaded {
    pub contracts: Vec<Contract>,
    pub files: Vec<String>,
    pub problems: Vec<Problem>,
}

/// One `CONTRACT.md` found on disk. `directory` is its folder as the wire `dir` names it, and
/// `scope` is relative to the root.
struct Candidate {
    directory: String,
    disk: PathBuf,
    scope: String,
}

impl Project {
    /// Where the contract `name` of `scope` lives, as the wire names its folder: under the
    /// tree, or with `is_private` under `<state>/private/`.
    #[inline]
    #[must_use]
    pub fn build_contract_directory(&self, scope: &str, name: &str) -> String {
        if self.is_private {
            return show_path(
                &self.root,
                &self.state.build_private_contract_path(scope, name),
            );
        }

        if scope.is_empty() {
            format!("{CONTRACTS_DIRECTORY}/{name}")
        } else {
            format!("{scope}/{CONTRACTS_DIRECTORY}/{name}")
        }
    }
}

/// Find and load every contract of the project.
///
/// A contract is `<scope>/.contracts/<name>/CONTRACT.md`, read from the tree and, with
/// `is_private`, from `<state>/private/`. A symlinked or non-regular document is skipped. A
/// document, receipt or notes file that does not load gives one problem, and every other
/// contract still loads. A name used twice gives a problem for the later one. Files that
/// `exempt` names are never governed, and a document under an exempt path is not a contract
/// of the project. A contract whose frontmatter names a pack also governs no file that
/// `[[pack.exempt]]` takes out of it.
#[inline]
pub fn read_contracts(project: &Project, exempt: &Exemptions) -> Result<Loaded, Problem> {
    let files = list_files(&project.root, &project.state.path)?;
    let mut candidates: Vec<Candidate> = files
        .iter()
        .filter(|file| !exempt.is_exempt(file))
        .filter_map(|file| {
            let scope = find_scope(file)?;
            Some(Candidate {
                directory: file.strip_suffix(&format!("/{CONTRACT_FILE}"))?.to_owned(),
                disk: project.root.join(file),
                scope,
            })
        })
        .collect();

    if project.is_private {
        candidates.extend(find_private(project)?);
    }

    let mut loaded = Loaded {
        contracts: Vec::new(),
        files,
        problems: Vec::new(),
    };

    for candidate in candidates {
        match read_contract(project, &candidate, &loaded.files, exempt) {
            Ok(Some(contract)) => loaded.contracts.push(contract),
            Ok(None) => {},
            Err(problem) => loaded.problems.push(problem),
        }
    }

    sort_and_check_names(&mut loaded);
    Ok(loaded)
}

/// The scope of a path that names a contract document, `<scope>/.contracts/<name>/CONTRACT.md`
/// with no other `.contracts` folder in it, or `None` for any other path.
fn find_scope(path: &str) -> Option<String> {
    let parts: Vec<&str> = path.split('/').collect();
    let (file, folders) = parts.split_last()?;
    let (_, above) = folders.split_last()?;
    let (contracts, scope) = above.split_last()?;
    let nested = scope.contains(&CONTRACTS_DIRECTORY);
    (*file == CONTRACT_FILE && *contracts == CONTRACTS_DIRECTORY && !nested)
        .then(|| scope.join("/"))
}

fn find_private(project: &Project) -> Result<Vec<Candidate>, Problem> {
    let base = project.state.build_private_path();

    if !base.is_dir() {
        return Ok(Vec::new());
    }

    let mut candidates = Vec::new();

    for entry in WalkBuilder::new(&base)
        .standard_filters(false)
        .follow_links(false)
        .build()
    {
        let found = entry.map_err(|error| {
            Problem::new(".", format!("cannot list private contracts: {error:#}"))
        })?;
        let Some(inside) = found.path().strip_prefix(&base).ok().and_then(Path::to_str) else {
            continue;
        };
        let relative = inside.replace('\\', "/");

        if let Some(scope) = find_scope(&relative) {
            let disk = found.path().to_path_buf();
            let folder = disk.parent().map(Path::to_path_buf).unwrap_or_default();
            candidates.push(Candidate {
                directory: show_path(&project.root, &folder),
                disk,
                scope,
            });
        }
    }

    candidates.sort_by(|left, right| left.directory.cmp(&right.directory));
    Ok(candidates)
}

/// A path relative to the root when it is inside it, else the absolute path.
fn show_path(root: &Path, path: &Path) -> String {
    let relative = path.strip_prefix(root).unwrap_or(path);
    relative.to_string_lossy().replace('\\', "/")
}

fn read_contract(
    project: &Project,
    candidate: &Candidate,
    files: &[String],
    exempt: &Exemptions,
) -> Result<Option<Contract>, Problem> {
    let path = format!("{}/{CONTRACT_FILE}", candidate.directory);
    let metadata =
        fs::symlink_metadata(&candidate.disk).map_err(|error| Problem::from_io(&path, &error))?;

    if !metadata.is_file() {
        return Ok(None);
    }

    if usize::try_from(metadata.len()).map_or(true, |bytes| bytes > DOCUMENT_BYTES) {
        return Err(Problem::new(
            &path,
            "the document is larger than 64 KiB".to_owned(),
        ));
    }

    let text =
        fs::read_to_string(&candidate.disk).map_err(|error| Problem::from_io(&path, &error))?;
    let document = parse_document(&path, &text)?;
    let governs =
        Governs::new(&document.governs).map_err(|error| Problem::new(&path, error.to_string()))?;
    let receipt = read_receipt(&project.root, &candidate.directory)?;
    let notes = read_notes(&project.root, &candidate.directory)?;
    Ok(Some(Contract {
        clauses: document.clauses,
        description: document.description,
        directory: candidate.directory.clone(),
        document: text,
        governed: list_governed_files(
            &candidate.scope,
            &governs,
            exempt,
            document.pack.is_some().then_some(document.name.as_str()),
            files,
        ),
        governs: document.governs,
        kind: document.kind,
        name: document.name,
        notes,
        pack: document.pack,
        receipt,
        scope: candidate.scope.clone(),
        title: document.title,
    }))
}

fn sort_and_check_names(loaded: &mut Loaded) {
    let depth = |scope: &str| {
        if scope.is_empty() {
            0
        } else {
            scope.split('/').count()
        }
    };
    loaded.contracts.sort_by(|left, right| {
        (depth(&left.scope), &left.scope, &left.name, &left.directory).cmp(&(
            depth(&right.scope),
            &right.scope,
            &right.name,
            &right.directory,
        ))
    });
    let mut names = BTreeSet::new();
    let mut kept = Vec::new();

    for contract in mem::take(&mut loaded.contracts) {
        if names.insert(contract.name.clone()) {
            kept.push(contract);
            continue;
        }

        loaded.problems.push(
            Problem::new(
                &format!("{}/{CONTRACT_FILE}", contract.directory),
                format!("the name {:?} is used by another contract", contract.name),
            )
            .with_location(name_line(&contract.document), None)
            .with_help(
                "Rename one of the two contracts; `tenet ask <name>` needs one keeper per name.",
            ),
        );
    }

    loaded.contracts = kept;
    loaded
        .problems
        .sort_by(|left, right| (&left.path, left.line).cmp(&(&right.path, right.line)));
}

fn name_line(document: &str) -> usize {
    (1_usize..)
        .zip(document.lines())
        .find(|(_, line)| line.starts_with("name:"))
        .map_or(1, |(number, _)| number)
}
