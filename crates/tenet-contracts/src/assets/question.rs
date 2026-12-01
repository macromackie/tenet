use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::{AskedBy, QuestionKind};

/// One open question for a person. `id` is `q-` plus 8 hex characters of a hash of `kind`,
/// `clause` and `text`.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Question {
    pub asked_by: AskedBy,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clause: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub id: String,
    pub kind: QuestionKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    pub options: Vec<QuestionOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub text: String,
}

/// What a person may choose for a question, tagged by `do`.
#[expect(
    clippy::empty_enum_variants_with_brackets,
    reason = "`drop` and `fix` refuse unknown fields beside `do`, which serde allows for a unit \
              variant"
)]
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "snake_case", tag = "do")]
pub enum QuestionEffect {
    /// Remove the clause.
    Drop {},
    /// Change nothing in the contract, because the code is wrong.
    Fix {},
    /// Append `text` to the keeper's notes.
    Note { text: String },
    /// Add or replace the clause with this sentence, as stated.
    State { sentence: String },
}

/// One choice offered for a question, with the key a person presses.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct QuestionOption {
    pub effect: QuestionEffect,
    pub key: String,
    pub label: String,
}

/// `assets/questions.json`: the open questions of a contract.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Questions {
    pub questions: Vec<Question>,
    pub schema: QuestionsSchema,
}

/// The fixed `schema` value of a questions file, `tenet.questions/1`.
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub enum QuestionsSchema {
    #[default]
    #[serde(rename = "tenet.questions/1")]
    V1,
}
