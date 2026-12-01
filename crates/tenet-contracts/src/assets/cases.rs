use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::{CaseKind, Expected, ShapeError};

/// One exam case. It has edits or a tree, never both.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(into = "RawCase", try_from = "RawCase")]
pub struct Case {
    pub expected: Expected,
    pub input: CaseInput,
    pub kind: CaseKind,
    pub name: String,
    pub why: String,
}

/// What a case examines: edits to the governed code (none means the code as it is), or a folder
/// under `assets/` used as the whole scope.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum CaseInput {
    Edits(Vec<Edit>),
    Tree(String),
}

/// `assets/cases/<clause id>.json`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Cases {
    pub cases: Vec<Case>,
    pub clause: String,
    pub schema: CasesSchema,
}

/// The fixed `schema` value of a cases file, `tenet.cases/1`.
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub enum CasesSchema {
    #[default]
    #[serde(rename = "tenet.cases/1")]
    V1,
}

/// One exact replacement in one file. `path` is relative to the contract's scope. `line` or
/// `occurrence` picks one of several matches.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Edit {
    pub find: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occurrence: Option<usize>,
    pub path: String,
    pub replace: String,
}

/// A case as it is written, before the choice between edits and a tree is checked.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct RawCase {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    edits: Option<Vec<Edit>>,
    expected: Expected,
    kind: CaseKind,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tree: Option<String>,
    why: String,
}

impl TryFrom<RawCase> for Case {
    type Error = ShapeError;

    #[inline]
    fn try_from(raw: RawCase) -> Result<Self, Self::Error> {
        let input = match (raw.edits, raw.tree) {
            (Some(_), Some(_)) => return Err(ShapeError::EditsAndTree),
            (None, None) => return Err(ShapeError::NoEditsOrTree),
            (Some(edits), None) => CaseInput::Edits(edits),
            (None, Some(tree)) => CaseInput::Tree(tree),
        };
        Ok(Self {
            expected: raw.expected,
            input,
            kind: raw.kind,
            name: raw.name,
            why: raw.why,
        })
    }
}

impl From<Case> for RawCase {
    #[inline]
    fn from(case: Case) -> Self {
        let (edits, tree) = match case.input {
            CaseInput::Edits(edits) => (Some(edits), None),
            CaseInput::Tree(tree) => (None, Some(tree)),
        };
        Self {
            edits,
            expected: case.expected,
            kind: case.kind,
            name: case.name,
            tree,
            why: case.why,
        }
    }
}
