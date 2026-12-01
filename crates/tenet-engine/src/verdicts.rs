use alloc::collections::BTreeMap;
use std::{
    fs::{self, OpenOptions},
    io::{self, Write as _},
    path::Path,
};

use serde::{Deserialize, Serialize};
use tenet_contracts::{Clause, DecidedBy, Models, Problem, Reason, ReceiptEntry, State, hash_text};
use tenet_report::FindingReport;

/// The states a cached verdict may hold: a clause that was decided.
const CACHED_STATES: [State; 2] = [State::Holds, State::Violated];

/// One line of `verdicts.jsonl`: a clause verdict and the key it is reused under.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct VerdictLine {
    pub by: DecidedBy,
    pub clause: String,
    pub contract: String,
    pub findings: Vec<FindingReport>,
    pub key: String,
    pub reason: Option<Reason>,
    pub state: State,
}

/// The verdict cache as it was read, by key. A later line for a key wins.
#[derive(Debug, Default)]
pub(crate) struct Verdicts {
    lines: BTreeMap<String, VerdictLine>,
}

impl Verdicts {
    /// The cached verdict of the clause `clause` of `contract` under `key`.
    pub(crate) fn find(&self, key: &str, contract: &str, clause: &str) -> Option<&VerdictLine> {
        self.lines
            .get(key)
            .filter(|line| line.contract == contract && line.clause == clause)
    }

    /// Read the cache at `path`. A missing file is an empty cache. A line that does not
    /// decode, such as the torn tail of a killed run, is no verdict.
    pub(crate) fn read(path: &Path, shown: &str) -> Result<Self, Problem> {
        let text = match fs::read_to_string(path) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(error) => return Err(Problem::from_io(shown, &error)),
        };
        let lines = text
            .lines()
            .filter_map(|line| serde_json::from_str::<VerdictLine>(line).ok())
            .map(|line| (line.key.clone(), line))
            .collect();
        Ok(Self { lines })
    }
}

/// Append verdicts to the cache at `path` under an exclusive lock. Only `holds` and `violated`
/// are written.
pub(crate) fn append_verdicts(
    path: &Path,
    shown: &str,
    lines: &[VerdictLine],
) -> Result<(), Problem> {
    let text: String = lines
        .iter()
        .filter(|line| CACHED_STATES.contains(&line.state))
        .filter_map(|line| serde_json::to_string(line).ok())
        .flat_map(|line| [line, "\n".to_owned()])
        .collect();

    if text.is_empty() {
        return Ok(());
    }

    let failed = |error: io::Error| Problem::from_io(shown, &error);

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(failed)?;
    }

    let mut file = OpenOptions::new()
        .append(true)
        .create(true)
        .open(path)
        .map_err(failed)?;
    file.lock().map_err(failed)?;
    let written = file.write_all(text.as_bytes()).and_then(|()| file.flush());
    file.unlock().map_err(failed)?;
    written.map_err(failed)
}

/// The key a verdict is reused under.
///
/// It is the BLAKE3 hash of the clause's sentence hash, the
/// canonical JSON of its receipt entry, the hash of the contract's governed files and, for a
/// clause settled by reading, the keeper and examiner model ids.
pub(crate) fn build_verdict_key(
    clause: &Clause,
    entry: &ReceiptEntry,
    governed: &str,
    reading: Option<&Models>,
) -> String {
    let canonical = serde_json::to_value(entry)
        .map(|value| value.to_string())
        .unwrap_or_default();
    let (keeper, examiner) = reading.map_or(("", ""), |models| {
        (models.keeper.as_str(), models.examiner.as_str())
    });
    let parts = [
        hash_text(&clause.sentence),
        canonical,
        governed.to_owned(),
        keeper.to_owned(),
        examiner.to_owned(),
    ];
    hash_text(&parts.join("\0"))
}
