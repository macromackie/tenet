use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tenet_contracts::{DecidedBy, Finding, Kind, Question, Reason, Source, State};

/// One clause as a command saw it: its state, what decided it, and what was found.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ClauseReport {
    pub by: DecidedBy,
    #[serde(rename = "cached")]
    pub did_hit_cache: bool,
    pub findings: Vec<FindingReport>,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<Reason>,
    pub sentence: String,
    pub source: Source,
    pub state: State,
}

/// One contract and the clauses a command considered. `dir` is relative to the project root.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ContractReport {
    pub clauses: Vec<ClauseReport>,
    #[serde(rename = "dir")]
    pub directory: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<Kind>,
    pub name: String,
    /// The pack that shipped the contract, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pack: Option<String>,
}

/// A located finding, with how it was found.
///
/// `found_by` reads like
/// `script checks/zero-disables.test.ts` or `reading`. `output` is the tail of a failing check's
/// output, set when no keeper explained the failure.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[schemars(deny_unknown_fields)]
pub struct FindingReport {
    #[serde(flatten)]
    pub finding: Finding,
    pub found_by: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
}

/// An open question and the contract whose keeper, or the lead, asked it.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[schemars(deny_unknown_fields)]
pub struct QuestionReport {
    pub contract: String,
    #[serde(flatten)]
    pub question: Question,
}
