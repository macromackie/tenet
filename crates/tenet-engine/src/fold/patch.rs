use std::{fs, path::Path};

use tenet_contracts::{DecidedBy, Problem, State, hash_file};
use tenet_report::{Action, Command, Failure, FileOutcome, FixedClause, Patch, PatchedFile};
use tenet_worker::{ClauseDecided, ClauseRef, PatchFile};

use super::{Decision, Fold};
use crate::failure::{build_document_failure, build_protocol_failure};

/// The path segments that a patched project path never holds.
const REFUSED_PATH_SEGMENTS: [&str; 4] = ["", ".", "..", ".git"];

impl Fold<'_> {
    /// Apply a patch to project source. A file is written only while it still has the hash of
    /// the file the patch was made from, and a new file only while none exists. Any other file
    /// is left alone and reported.
    pub(super) fn apply_patch(&mut self, patch: tenet_worker::Patch) {
        let root = self.context.read_root().to_path_buf();
        let mut files = Vec::new();

        for file in &patch.files {
            let outcome = match write_file(&root, file) {
                Ok(outcome) => outcome,
                Err(failure) => {
                    self.fail(*failure);
                    FileOutcome::LeftAlone
                },
            };
            let action = match outcome {
                FileOutcome::Applied => Some(Action::Updated),
                FileOutcome::Created => Some(Action::Created),
                FileOutcome::LeftAlone => None,
            };

            if let Some(done) = action.filter(|_| self.command != Command::Fix) {
                self.record(&file.path, done, "fix kept".to_owned(), None);
            }

            files.push(PatchedFile {
                outcome,
                path: file.path.clone(),
            });
        }

        self.hold_fixed(&files, &patch.fixes);
        let repaired = patch.fixes.into_iter().map(|fixed| {
            FixedClause {
                clause: fixed.clause,
                contract: fixed.contract,
            }
        });

        match &mut self.patch {
            Some(earlier) => {
                earlier.accepted_by.extend(patch.accepted_by);
                earlier.diff.push_str(&patch.diff);
                earlier.files.extend(files);
                earlier.fixes.extend(repaired);
            },
            None => {
                self.patch = Some(Patch {
                    accepted_by: patch.accepted_by,
                    diff: patch.diff,
                    files,
                    fixes: repaired.collect(),
                });
            },
        }
    }

    /// When every file of a patch was written, record that the clauses it repairs hold: every
    /// affected keeper found them holding on exactly that code. The verdicts are not cached, so
    /// the next check decides them again.
    fn hold_fixed(&mut self, written: &[PatchedFile], repaired: &[ClauseRef]) {
        if written
            .iter()
            .any(|file| file.outcome == FileOutcome::LeftAlone)
        {
            return;
        }

        for fixed in repaired {
            let _added: bool = self.touched_contracts.insert(fixed.contract.clone());
            let event = ClauseDecided {
                by: DecidedBy::Reading,
                check: None,
                clause: fixed.clause.clone(),
                contract: fixed.contract.clone(),
                cost_usd: 0.0,
                findings: Vec::new(),
                reason: None,
                state: State::Holds,
            };
            let at = (fixed.contract.clone(), fixed.clause.clone());
            let decision = Decision {
                event,
                is_cacheable: false,
            };
            drop(self.decisions.insert(at, decision));
        }
    }
}

/// Write one file of a patch when the file on disk is the one the patch was made from.
fn write_file(root: &Path, file: &PatchFile) -> Result<FileOutcome, Box<Failure>> {
    if !is_project_path(&file.path) {
        return Err(build_protocol_failure(format!(
            "The worker sent a patch for {:?}, which is not a path inside the project.",
            file.path
        )));
    }

    let disk = root.join(&file.path);
    let current = hash_file(&disk).map_err(|problem| build_document_failure(&problem))?;
    let outcome = match (&file.original, current) {
        (Some(original), Some(found)) if *original == found => FileOutcome::Applied,
        (None, None) => FileOutcome::Created,
        (Some(_) | None, Some(_)) | (Some(_), None) => return Ok(FileOutcome::LeftAlone),
    };
    let written = disk
        .parent()
        .map_or(Ok(()), fs::create_dir_all)
        .and_then(|()| fs::write(&disk, &file.content));
    written.map_err(|error| build_document_failure(&Problem::from_io(&file.path, &error)))?;
    Ok(outcome)
}

/// Tell whether `path` names a file inside the project: relative, with no `.` or `..` part,
/// and not inside `.git`.
fn is_project_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && path
            .split('/')
            .all(|part| !REFUSED_PATH_SEGMENTS.contains(&part))
}
