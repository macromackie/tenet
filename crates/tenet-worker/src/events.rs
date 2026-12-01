use serde::{Deserialize, Serialize};
use tenet_contracts::{
    ContractChange,
    DecidedBy,
    Finding,
    Kind,
    PieceKind,
    Question,
    Reason,
    ReceiptEntry,
    Role,
    State,
};

/// Why a job failed, as its `done` event says.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    BadRequest,
    Budget,
    Cancelled,
    Internal,
    NoModel,
    Protocol,
    Provider,
    SandboxUnavailable,
}

/// The state of one clause as a job decided it.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ClauseDecided {
    pub by: DecidedBy,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub check: Option<FailedCheck>,
    pub clause: String,
    pub contract: String,
    pub cost_usd: f64,
    pub findings: Vec<Finding>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<Reason>,
    pub state: State,
}

/// One clause of one contract.
#[derive(Clone, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ClauseRef {
    pub clause: String,
    pub contract: String,
}

/// One edit to a `CONTRACT.md` for the CLI to apply.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ContractEdit {
    pub change: ContractChange,
    pub name: String,
}

/// What one model call cost.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Cost {
    pub model: String,
    pub role: Role,
    pub usd: f64,
}

/// The end of a job. `error` is present when `ok` is false.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Done {
    pub cost_usd: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<JobError>,
    #[serde(rename = "ok")]
    pub is_ok: bool,
    pub requests: u64,
}

/// The listed check that failed, as reported with a clause. `exit` is null when the command did
/// not exit by itself.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct FailedCheck {
    #[serde(deserialize_with = "Option::deserialize")]
    pub exit: Option<i32>,
    pub ms: u64,
    pub output: String,
    pub run: Vec<String>,
}

/// How far one `improve` job got.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Funnel {
    pub bugs_confirmed: usize,
    pub candidates: usize,
    pub clauses_passed: usize,
    pub fixes_kept: usize,
    pub pieces_visited: usize,
}

/// Why a job failed.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct JobError {
    pub code: ErrorCode,
    pub message: String,
}

/// A repair that the failing checks, the fixed suite and the surface accepted.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Patch {
    pub accepted_by: Vec<String>,
    pub diff: String,
    pub files: Vec<PatchFile>,
    pub fixes: Vec<ClauseRef>,
}

/// The new content of one file. `original` is the hash of the file the patch was made from, or
/// null for a new file.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PatchFile {
    pub content: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub original: Option<String>,
    pub path: String,
}

/// A piece of code that a scan sorted.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Piece {
    pub kind: PieceKind,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub split: Option<Vec<SplitPart>>,
}

/// A line of progress for a person to read.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Progress {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clause: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contract: Option<String>,
    pub text: String,
}

/// A new entry of a contract's `questions.json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct QuestionAsked {
    pub contract: String,
    pub question: Question,
}

/// The new receipt entry of one clause.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ReceiptUpdate {
    pub clause: String,
    pub contract: String,
    pub entry: ReceiptEntry,
}

/// One part of a mixed piece, as the scan proposes to split it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SplitPart {
    pub kind: Kind,
    pub path: String,
}

/// A file the worker wrote under an assets folder.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Wrote {
    pub path: String,
}
