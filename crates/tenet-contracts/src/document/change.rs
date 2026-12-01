use serde::{Deserialize, Serialize};

use crate::{DraftClause, Kind, Source};

/// One edit to a `CONTRACT.md` that the worker sends for the CLI to apply. Each is a JSON object
/// with one key.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "snake_case")]
pub enum ContractChange {
    AddClause(DraftClause),
    Create(CreateContract),
    DropClause(DropClause),
    ReplaceClause(ReplaceClause),
    SetGoverns(SetGoverns),
}

/// A new contract, rendered in canonical form. `dir` is relative to the project root.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CreateContract {
    pub clauses: Vec<DraftClause>,
    pub description: String,
    #[serde(rename = "dir")]
    pub directory: String,
    pub governs: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intro: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<Kind>,
    pub name: String,
    pub title: String,
}

/// Remove the clause with this id.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DropClause {
    pub id: String,
}

/// Replace the sentence and source of the clause with this id.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ReplaceClause {
    pub id: String,
    pub sentence: String,
    pub source: Source,
}

/// Set the `governs` globs of the contract.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SetGoverns {
    pub governs: Vec<String>,
}
