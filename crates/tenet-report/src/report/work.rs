use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tenet_contracts::{Kind, PieceKind};

/// What Tenet did to a file it wrote.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Created,
    Removed,
    Updated,
}

/// What `tenet fix` did with one file of its patch. A file that changed since the patch was made
/// is left alone.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum FileOutcome {
    Applied,
    Created,
    LeftAlone,
}

/// A file Tenet wrote. `what` says why, in a few words. `clause` is set when the change rewrote
/// a clause sentence.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    pub action: Action,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clause: Option<ClauseEdit>,
    pub path: String,
    pub what: String,
}

/// A clause sentence before and after a change.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ClauseEdit {
    pub after: String,
    pub before: String,
}

/// A clause a patch repairs.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct FixedClause {
    pub clause: String,
    pub contract: String,
}

/// What one `tenet improve` run got through.
#[derive(Clone, Copy, Debug, Deserialize, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Funnel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub budget_usd: Option<f64>,
    pub bugs_confirmed: usize,
    pub candidates: usize,
    pub clauses_passed: usize,
    pub fixes_kept: usize,
    pub pieces_visited: usize,
}

/// The patch of `tenet fix`, with the keepers and suites that accepted it.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Patch {
    pub accepted_by: Vec<String>,
    pub diff: String,
    pub files: Vec<PatchedFile>,
    pub fixes: Vec<FixedClause>,
}

/// One file of a patch and what happened to it.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PatchedFile {
    pub outcome: FileOutcome,
    pub path: String,
}

/// One row of the map: a scope folder or file, its kind, its clause counts and a proposed split.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Piece {
    pub holds: usize,
    pub kind: PieceKind,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub split: Vec<Split>,
    pub unverified: usize,
    pub violated: usize,
}

/// One part of a proposed split.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Split {
    pub kind: Kind,
    pub path: String,
}
