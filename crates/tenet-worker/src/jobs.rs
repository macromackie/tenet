use alloc::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tenet_contracts::Finding;

/// Clause ids to work on, by contract name.
pub type ClauseSelection = BTreeMap<String, Vec<String>>;

/// Who asks a keeper a question.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Asker {
    Agent,
    Person,
}

/// The name of a job, which picks the worker's handler.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Job {
    Ask,
    Check,
    Examine,
    Fix,
    Improve,
    Require,
    Scan,
}

/// The payload of a request. Its variant is the request's `job`.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Payload {
    Ask(AskPayload),
    Check(CheckPayload),
    Examine(ExaminePayload),
    Fix(FixPayload),
    Improve(SurveyPayload),
    Require(RequirePayload),
    Scan(SurveyPayload),
}

impl Job {
    /// The name of the job on the wire, such as `check`.
    #[inline]
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::Check => "check",
            Self::Examine => "examine",
            Self::Fix => "fix",
            Self::Improve => "improve",
            Self::Require => "require",
            Self::Scan => "scan",
        }
    }
}

impl Payload {
    /// Decodes the payload of a request whose `job` is `job`, refusing unknown fields.
    pub(crate) fn decode(job: Job, value: Value) -> serde_json::Result<Self> {
        Ok(match job {
            Job::Ask => Self::Ask(serde_json::from_value(value)?),
            Job::Check => Self::Check(serde_json::from_value(value)?),
            Job::Examine => Self::Examine(serde_json::from_value(value)?),
            Job::Fix => Self::Fix(serde_json::from_value(value)?),
            Job::Improve => Self::Improve(serde_json::from_value(value)?),
            Job::Require => Self::Require(serde_json::from_value(value)?),
            Job::Scan => Self::Scan(serde_json::from_value(value)?),
        })
    }

    /// The job this payload belongs to.
    #[inline]
    #[must_use]
    pub const fn to_job(&self) -> Job {
        match *self {
            Self::Ask(_) => Job::Ask,
            Self::Check(_) => Job::Check,
            Self::Examine(_) => Job::Examine,
            Self::Fix(_) => Job::Fix,
            Self::Improve(_) => Job::Improve,
            Self::Require(_) => Job::Require,
            Self::Scan(_) => Job::Scan,
        }
    }
}

/// The payload of an `ask` job. `question` is null to ask for the state of the contract.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct AskPayload {
    pub contract: String,
    pub from: Asker,
    #[serde(deserialize_with = "Option::deserialize")]
    pub question: Option<String>,
}

/// The payload of a `check` job: the uncached clauses to decide, the base commit, and the
/// changed paths.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CheckPayload {
    #[serde(deserialize_with = "Option::deserialize")]
    pub base: Option<String>,
    pub changed: Vec<String>,
    pub clauses: ClauseSelection,
}

/// The payload of an `examine` job: the clauses to run the gate on, and whether to sharpen
/// first.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ExaminePayload {
    pub clauses: ClauseSelection,
    #[serde(rename = "sharpen")]
    pub should_sharpen: bool,
}

/// The payload of a `fix` job.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct FixPayload {
    pub targets: Vec<FixTarget>,
}

/// One violated clause to fix, with the findings that located it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct FixTarget {
    pub clause: String,
    pub contract: String,
    pub findings: Vec<Finding>,
}

/// The payload of a `require` job: a sentence to add, where, by whom and when.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct RequirePayload {
    pub by: String,
    pub on: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub path: Option<String>,
    pub sentence: String,
}

/// The payload of a `scan` or an `improve` job: the paths to work on, and every project file.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SurveyPayload {
    pub files: Vec<String>,
    pub paths: Vec<String>,
}
