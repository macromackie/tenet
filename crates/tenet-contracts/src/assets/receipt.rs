use alloc::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{ExamBy, Expected, SettledBy, State};

/// One listed check of a clause. `run` is an argument list, and `files` maps each path under
/// `assets/` that the check needs to its hash.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CheckEntry {
    pub files: BTreeMap<String, String>,
    pub run: Vec<String>,
}

/// The last exam of one clause. `cases` is the hash of the cases file.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Exam {
    pub cases: String,
    pub examiner: String,
    #[serde(rename = "passed")]
    pub has_passed: bool,
    pub keeper: String,
    pub results: Vec<ExamResult>,
}

/// The answers a keeper gave on one case: one for a script, three for a reading.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ExamResult {
    pub by: ExamBy,
    pub case: String,
    pub expected: Expected,
    pub got: Vec<State>,
}

/// Where a synced pack contract came from. `document` is the hash of the shipped `CONTRACT.md`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackOrigin {
    pub document: String,
    pub name: String,
    pub version: String,
}

/// `assets/receipt.json`: per clause, its checks, its exam and what settles it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub clauses: BTreeMap<String, ReceiptEntry>,
    pub contract: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pack: Option<PackOrigin>,
    pub schema: ReceiptSchema,
}

/// The receipt entry of one clause. `sentence` is the hash of the clause sentence, and `exam` is
/// absent until an exam has run.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ReceiptEntry {
    pub checks: Vec<CheckEntry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exam: Option<Exam>,
    pub sentence: String,
    pub settled_by: SettledBy,
}

/// The fixed `schema` value of a receipt, `tenet.receipt/1`.
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub enum ReceiptSchema {
    #[default]
    #[serde(rename = "tenet.receipt/1")]
    V1,
}
