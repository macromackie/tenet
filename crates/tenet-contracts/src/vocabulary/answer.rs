use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::Verdict;

/// A keeper's answer from `tenet ask`. `clauses` are the ids it rests on.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Answer {
    pub clauses: Vec<String>,
    pub contract: String,
    pub evidence: Vec<Evidence>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suggestion: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verdict: Option<Verdict>,
}

/// One line of source an answer rests on.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Evidence {
    pub line: usize,
    pub path: String,
    pub text: String,
}
