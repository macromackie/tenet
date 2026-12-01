use alloc::collections::BTreeMap;

use globset::{Glob, GlobBuilder, GlobSet};

use super::GlobError;
use crate::Config;

/// The folder name that holds contracts.
pub const CONTRACTS_DIRECTORY: &str = ".contracts";

/// The path segments that name the current or the parent folder.
const DOT_SEGMENTS: [&str; 2] = [".", ".."];

/// The compiled `governs` globs of a contract, matched against paths relative to its scope.
///
/// A path matches when an inclusion matches it and no `!` exclusion does. With exclusions only,
/// every path matches unless excluded. A path under a `.contracts` folder matches only an
/// inclusion that names `.contracts`.
#[derive(Clone, Debug)]
pub struct Governs {
    contracts: GlobSet,
    excluded: GlobSet,
    files: GlobSet,
}

/// The compiled exemptions of `tenet.toml`.
///
/// No contract governs an `[[exempt]]` path. No contract from a pack governs a `[[pack.exempt]]`
/// path, or with `contract` only the pack contract of that name does not. All are matched
/// against paths relative to the project root.
#[derive(Clone, Debug)]
pub struct Exemptions {
    contract_glob_sets: BTreeMap<String, GlobSet>,
    pack: GlobSet,
    paths: GlobSet,
}

impl Exemptions {
    /// Tell whether the project file `path` is exempt from every contract.
    #[inline]
    #[must_use]
    pub fn is_exempt(&self, path: &str) -> bool {
        self.paths.is_match(path)
    }

    /// Tell whether the project file `path` is exempt from the contract named `contract` that came
    /// from a pack. This is the one rule for a pack contract's files.
    #[inline]
    #[must_use]
    pub fn is_pack_contract_exempt(&self, path: &str, contract: &str) -> bool {
        self.is_pack_exempt(path)
            || self
                .contract_glob_sets
                .get(contract)
                .is_some_and(|set| set.is_match(path))
    }

    /// Tell whether the project file `path` is exempt from every contract that came from a pack.
    #[inline]
    #[must_use]
    pub fn is_pack_exempt(&self, path: &str) -> bool {
        self.is_exempt(path) || self.pack.is_match(path)
    }

    /// Compile the exempt paths of `config`, or say which one is not a valid glob.
    #[inline]
    pub fn new(config: &Config) -> Result<Self, GlobError> {
        let entries = config
            .pack
            .as_ref()
            .map(|table| table.exempt.as_slice())
            .unwrap_or_default();
        let mut every = Vec::new();
        let mut contract_globs: BTreeMap<String, Vec<Glob>> = BTreeMap::new();

        for entry in entries {
            let glob = compile_exempt(&entry.path)?;

            match &entry.contract {
                Some(contract) => {
                    contract_globs
                        .entry(contract.clone())
                        .or_default()
                        .push(glob);
                },
                None => every.push(glob),
            }
        }

        let paths = config
            .exempt
            .iter()
            .map(|entry| compile_exempt(&entry.path))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self {
            contract_glob_sets: contract_globs
                .into_iter()
                .map(|(contract, globs)| Ok((contract, build(&globs)?)))
                .collect::<Result<_, GlobError>>()?,
            pack: build(&every)?,
            paths: build(&paths)?,
        })
    }
}

impl Governs {
    /// Tell whether the path, relative to the scope, is governed.
    #[inline]
    #[must_use]
    pub fn is_match(&self, path: &str) -> bool {
        let included = if is_under_contracts(path) {
            self.contracts.is_match(path)
        } else {
            self.files.is_match(path)
        };
        included && !self.excluded.is_match(path)
    }

    /// Compile `governs`, or say in one sentence why a glob is refused.
    #[inline]
    pub fn new(globs: &[String]) -> Result<Self, GlobError> {
        if globs.is_empty() {
            return Err(GlobError::NoGlob);
        }

        let mut files = Vec::new();
        let mut contracts = Vec::new();
        let mut excluded = Vec::new();

        for glob in globs {
            let (pattern, exclusion) = match glob.strip_prefix('!') {
                Some(pattern) => (pattern, true),
                None => (glob.as_str(), false),
            };
            check_relative(glob, pattern)?;
            let compiled = compile(pattern)?;

            if exclusion {
                excluded.push(compiled);
                continue;
            }

            if pattern.split('/').any(|part| part == CONTRACTS_DIRECTORY) {
                contracts.push(compiled.clone());
            }

            files.push(compiled);
        }

        if files.is_empty() {
            files.push(compile("**")?);
        }

        Ok(Self {
            contracts: build(&contracts)?,
            excluded: build(&excluded)?,
            files: build(&files)?,
        })
    }
}

/// Tell whether a relative path lies under a `.contracts` folder.
#[inline]
#[must_use]
pub fn is_under_contracts(path: &str) -> bool {
    path.split('/').any(|part| part == CONTRACTS_DIRECTORY)
}

fn build(globs: &[Glob]) -> Result<GlobSet, GlobError> {
    Ok(GlobSet::new(globs)?)
}

fn check_relative(glob: &str, pattern: &str) -> Result<(), GlobError> {
    if pattern.is_empty() {
        return Err(GlobError::Empty {
            glob: glob.to_owned(),
        });
    }

    if pattern.starts_with('/') {
        return Err(GlobError::Rooted {
            glob: glob.to_owned(),
        });
    }

    if pattern.split('/').any(|part| DOT_SEGMENTS.contains(&part)) {
        return Err(GlobError::DotSegment {
            glob: glob.to_owned(),
        });
    }

    Ok(())
}

/// Compile one exempt path, or say why it is not a valid glob.
pub(super) fn compile_exempt(path: &str) -> Result<Glob, GlobError> {
    check_relative(path, path)?;
    compile(path)
}

fn compile(pattern: &str) -> Result<Glob, GlobError> {
    GlobBuilder::new(pattern)
        .literal_separator(true)
        .build()
        .map_err(|error| {
            GlobError::Invalid {
                kind: error.kind().clone(),
                pattern: pattern.to_owned(),
            }
        })
}
