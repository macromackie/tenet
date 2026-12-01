use std::{fs, path::Path};

use tenet_contracts::{
    CONTRACT_FILE,
    CONTRACTS_DIRECTORY,
    ContractChange,
    Problem,
    Source,
    is_name,
    parse_document,
    write_change,
};
use tenet_report::{Action, ClauseEdit, Command, Failure};
use tenet_worker::ContractEdit;

use super::{Fold, REFUSED_SCOPE_SEGMENTS};
use crate::{
    context::show_path,
    failure::{build_document_failure, build_protocol_failure},
    words::count,
};

impl Fold<'_> {
    /// Apply one contract edit through the store. A job that never changes a contract, and an
    /// edit of a stated or pack clause, are refused. Only `tenet ask` never changes a
    /// contract.
    pub(super) fn edit_contract(&mut self, edit: ContractEdit) {
        if self.command == Command::Ask {
            self.fail(*build_protocol_failure(format!(
                "The worker tried to change the contract {:?} in a job that never changes a \
                 contract.",
                edit.name
            )));

            return;
        }

        let placed = match &edit.change {
            ContractChange::Create(create) => {
                self.place(&edit.name, &create.name, &create.directory)
            },
            ContractChange::AddClause(_)
            | ContractChange::DropClause(_)
            | ContractChange::ReplaceClause(_)
            | ContractChange::SetGoverns(_) => self.find_directory(&edit.name),
        };
        let Some(directory) = placed else {
            return;
        };
        let root = self.context.read_root().to_path_buf();
        let before = match guard(&root, &directory, &edit) {
            Ok(before) => before,
            Err(refused) => {
                self.fail(*refused);

                return;
            },
        };

        match write_change(&root, &directory, &edit.change) {
            Ok(document) => self.record_edit(&directory, &edit, &document, before),
            Err(problem) => self.fail(*build_document_failure(&problem)),
        }

        drop(self.directories.insert(edit.name.clone(), directory));
        let _added: bool = self.touched_contracts.insert(edit.name);
    }

    /// The folder of the contract `name`, or a protocol failure when no such contract exists.
    pub(super) fn find_directory(&mut self, name: &str) -> Option<String> {
        let found = self.directories.get(name).cloned();

        if found.is_none() {
            self.fail(*build_protocol_failure(format!(
                "The worker named the contract {name:?}, which does not exist."
            )));
        }

        found
    }

    /// Where a new contract goes: exactly the folder the project names for its scope, which is
    /// `<scope>/.contracts/<name>` in the tree, or under the state directory with `--private`.
    /// A folder anywhere else is refused, so no file of the contract lands in two places.
    fn place(&mut self, name: &str, created: &str, directory: &str) -> Option<String> {
        let private = format!("{}/private/", self.context.show_state());
        let inside = if self.context.project.is_private {
            directory.strip_prefix(&private)
        } else {
            Some(directory)
        };
        let suffix = format!("{CONTRACTS_DIRECTORY}/{created}");
        let scope = inside
            .and_then(|rest| rest.strip_suffix(&suffix))
            .map(|rest| rest.strip_suffix('/').unwrap_or(rest));
        let safe = scope.filter(|folder| {
            !folder.starts_with('/')
                && folder
                    .split('/')
                    .all(|part| !REFUSED_SCOPE_SEGMENTS.contains(&part))
        });
        let placed = safe.map(|folder| self.context.project.build_contract_directory(folder, name));

        match placed {
            Some(found) if found == directory && created == name && is_name(name) => Some(found),
            Some(_) | None => {
                let expected = self
                    .context
                    .project
                    .build_contract_directory("<scope>", name);
                self.fail(*build_protocol_failure(format!(
                    "The worker asked to create the contract {name:?} at {directory:?}, which is \
                     not `{expected}`."
                )));
                None
            },
        }
    }

    fn record_edit(
        &mut self,
        directory: &str,
        edit: &ContractEdit,
        document: &str,
        before: Option<(String, Source)>,
    ) {
        let path = format!("{directory}/{CONTRACT_FILE}");
        let created = matches!(edit.change, ContractChange::Create(_))
            || self
                .changes
                .iter()
                .any(|change| change.path == path && change.action == Action::Created);
        let clauses = parse_document(&path, document).map_or(0, |parsed| parsed.clauses.len());

        if created {
            let what = format!("drafted {}", count(clauses, "clause"));
            self.record(&path, Action::Created, what, None);
        } else {
            let (what, clause) = describe(&edit.change, before);
            self.record(&path, Action::Updated, what, clause);
        }
    }
}

/// What an edit of an existing contract did, in a few words, and the clause sentence it
/// changed.
fn describe(
    change: &ContractChange,
    before: Option<(String, Source)>,
) -> (String, Option<ClauseEdit>) {
    match change {
        ContractChange::AddClause(_) => ("added the clause".to_owned(), None),
        ContractChange::DropClause(_) => ("dropped a clause".to_owned(), None),
        ContractChange::ReplaceClause(replace) => {
            let (sentence, source) =
                before.unwrap_or_else(|| (String::new(), replace.source.clone()));
            let edited = ClauseEdit {
                after: replace.sentence.clone(),
                before: sentence,
            };
            (
                format!("changed {} clause", describe_source(&source)),
                Some(edited),
            )
        },
        ContractChange::Create(_) | ContractChange::SetGoverns(_) => {
            ("changed what it governs".to_owned(), None)
        },
    }
}

/// The sentence and source of the clause an edit replaces or drops. Tenet never changes a
/// stated clause, and only a pack update changes a pack clause, so an edit of either is
/// refused.
fn guard(
    root: &Path,
    directory: &str,
    edit: &ContractEdit,
) -> Result<Option<(String, Source)>, Box<Failure>> {
    let id = match &edit.change {
        ContractChange::DropClause(dropped) => &dropped.id,
        ContractChange::ReplaceClause(replaced) => &replaced.id,
        ContractChange::AddClause(_)
        | ContractChange::Create(_)
        | ContractChange::SetGoverns(_) => {
            return Ok(None);
        },
    };
    let path = format!("{directory}/{CONTRACT_FILE}");
    let text = fs::read_to_string(root.join(&path))
        .map_err(|error| build_document_failure(&Problem::from_io(&path, &error)))?;
    let document =
        parse_document(&path, &text).map_err(|problem| build_document_failure(&problem))?;
    let Some(clause) = document.clauses.into_iter().find(|clause| clause.id == *id) else {
        return Ok(None);
    };

    match clause.source {
        Source::Pack {} | Source::Stated { .. } => {
            Err(build_protocol_failure(format!(
                "The worker tried to change the {:?} clause {:?} of {:?}. Only a person changes a \
                 stated clause, and only a pack update changes a pack clause.",
                name_source(&clause.source),
                clause.sentence,
                show_path(root, &root.join(directory)),
            )))
        },
        Source::Derived { .. } | Source::Observed {} => Ok(Some((clause.sentence, clause.source))),
    }
}

/// A clause's source as a noun phrase with its article, such as `a derived`.
const fn describe_source(source: &Source) -> &'static str {
    match source {
        Source::Derived { .. } => "a derived",
        Source::Observed {} => "an observed",
        Source::Pack {} => "a pack",
        Source::Stated { .. } => "a stated",
    }
}

const fn name_source(source: &Source) -> &'static str {
    match source {
        Source::Derived { .. } => "derived",
        Source::Observed {} => "observed",
        Source::Pack {} => "pack",
        Source::Stated { .. } => "stated",
    }
}
