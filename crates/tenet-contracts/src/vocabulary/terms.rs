use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Who asks a question: the same three agents as [`Role`].
pub type AskedBy = Role;

/// What an exam case is: correct code, a planted or present violation, a rewrite with the same
/// behavior, or a repair of a violation present today.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaseKind {
    Bug,
    Fix,
    Good,
    Rewrite,
}

/// What decided a clause in one job: a script, a reading, a second reader after a disagreement,
/// or nothing.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum DecidedBy {
    None,
    Reading,
    Script,
    SecondReader,
}

/// How a keeper answered one exam case.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ExamBy {
    Reading,
    Script,
}

/// The state an exam case expects of its clause.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Expected {
    Holds,
    Violated,
}

/// The kind of a piece of code that a contract is about.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Boundary,
    Function,
    Machine,
    Package,
}

/// The kind of a piece found by a scan: a [`Kind`], a mix to split, or exempt.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum PieceKind {
    Boundary,
    Exempt,
    Function,
    Machine,
    Mixed,
    Package,
}

/// The kind of an open question for a person.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum QuestionKind {
    BehaviorChange,
    Disagreement,
    FailingDerived,
    NewClause,
    PackUpdate,
    Split,
    UnclearBug,
}

/// Why a clause is unverified.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    BehaviorChanged,
    Budget,
    CheckError,
    Disagreement,
    ExamFailed,
    KeeperError,
    NoModel,
    NotExamined,
    ReceiptStale,
}

/// How far a fix may reshape code: not at all, through adapters, or freely.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Reshape {
    Adapters,
    Free,
    Off,
}

/// The role of an agent, which picks its model.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Examiner,
    Keeper,
    Lead,
}

/// What settles a clause, as the gate decided it.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SettledBy {
    None,
    Reading,
    Script,
}

/// The state of one clause.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Holds,
    Unverified,
    Violated,
}

/// A keeper's short verdict on a question.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    Depends,
    No,
    Yes,
}
