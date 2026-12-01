use alloc::collections::BTreeSet;

use tenet_contracts::{Contract, Governs, Loaded, list_governed_files};
use tenet_report::Failure;

use crate::{context::Context, failure::build_failure, git::find_changes};

/// The contracts a `check` considers, the base it compares against, and the changed paths.
#[derive(Clone, Debug, Default)]
pub(crate) struct Selection {
    pub base: Option<String>,
    pub changed: Vec<String>,
    pub names: BTreeSet<String>,
}

/// What the targets of a command name: contracts by name, and paths relative to the root.
#[derive(Clone, Debug, Default)]
pub(crate) struct Targets {
    pub names: BTreeSet<String>,
    pub paths: Vec<String>,
}

impl Targets {
    /// Tell whether `contract` governs a file under one of the paths.
    pub(crate) fn has_governed_file(&self, contract: &Contract) -> bool {
        self.paths
            .iter()
            .any(|path| contract.governed.iter().any(|file| is_under(file, path)))
    }

    /// Read each target as a contract name, else as a path that exists. A target that is
    /// neither, or a path outside the project, is a failure.
    pub(crate) fn read(
        context: &Context,
        loaded: &Loaded,
        targets: &[String],
    ) -> Result<Self, Box<Failure>> {
        let mut read = Self::default();

        for target in targets {
            if loaded
                .contracts
                .iter()
                .any(|contract| contract.name == *target)
            {
                let _added: bool = read.names.insert(target.clone());
                continue;
            }

            let found = context
                .resolve_relative(target)
                .filter(|path| context.read_root().join(path).exists());

            match found {
                Some(path) => read.paths.push(path),
                None => {
                    return Err(build_failure(
                        "target",
                        format!(
                            "No contract is named {target:?}, and no project file is at \
                             {target:?}."
                        ),
                        "Name a contract or a path inside the project. Run `tenet` to see the \
                         contracts.",
                    ));
                },
            }
        }

        Ok(read)
    }
}

/// The contracts `tenet check` considers.
///
/// Without `include_all` and with a base, a contract is considered when a changed path matches its
/// `governs` or lies in its own folder. With `include_all`, with no git repository, or with no
/// base, every contract is. A path target narrows the set to contracts that govern a file under it,
/// and a contract named as a target is always considered.
pub(crate) fn select(
    context: &Context,
    loaded: &Loaded,
    targets: &[String],
    include_all: bool,
) -> Result<Selection, Box<Failure>> {
    let read = Targets::read(context, loaded, targets)?;
    let changes = if include_all {
        None
    } else {
        find_changes(context.read_root(), context.environment.base_ref.as_deref())
    };
    let state = format!("{}/", context.show_state());
    let names = loaded
        .contracts
        .iter()
        .filter(|contract| {
            if read.names.contains(&contract.name) {
                return true;
            }

            let narrowed = targets.is_empty() || read.has_governed_file(contract);
            narrowed
                && changes
                    .as_ref()
                    .is_none_or(|found| is_touched(context, contract, &found.paths, &state))
        })
        .map(|contract| contract.name.clone())
        .collect();
    Ok(match changes {
        Some(found) => {
            Selection {
                base: Some(found.base),
                changed: found.paths,
                names,
            }
        },
        None => {
            Selection {
                base: None,
                changed: Vec::new(),
                names,
            }
        },
    })
}

/// Tell whether `file` is `path` or lies under it. The path `.` is the whole project.
pub(crate) fn is_under(file: &str, path: &str) -> bool {
    path == "."
        || file == path
        || file
            .strip_prefix(path)
            .is_some_and(|rest| rest.starts_with('/'))
}

/// Tell whether a changed path matches the contract's `governs` or lies in its own folder.
/// Paths under the state directory are Tenet's own and govern nothing.
fn is_touched(context: &Context, contract: &Contract, changed: &[String], state: &str) -> bool {
    let own = format!("{}/", contract.directory);

    if changed.iter().any(|path| path.starts_with(&own)) {
        return true;
    }

    let outside: Vec<String> = changed
        .iter()
        .filter(|path| !path.starts_with(state))
        .cloned()
        .collect();
    Governs::new(&contract.governs).is_ok_and(|governs| {
        let pack_contract = contract.pack.is_some().then_some(contract.name.as_str());
        !list_governed_files(
            &contract.scope,
            &governs,
            &context.exempt,
            pack_contract,
            &outside,
        )
        .is_empty()
    })
}
