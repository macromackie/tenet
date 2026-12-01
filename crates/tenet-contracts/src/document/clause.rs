use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// One clause of a parsed contract. `line` is the 1-based line of its heading.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Clause {
    pub id: String,
    pub line: usize,
    pub prose: String,
    pub sentence: String,
    pub source: Source,
}

/// A clause as the lead drafts it, before the CLI writes it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DraftClause {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prose: Option<String>,
    pub sentence: String,
    pub source: Source,
}

/// Who wrote a clause, tagged by `type`.
#[expect(
    clippy::empty_enum_variants_with_brackets,
    reason = "`observed` and `pack` refuse unknown fields beside `type`, which serde allows for a \
              unit variant"
)]
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "snake_case", tag = "type")]
pub enum Source {
    /// Tenet derived it from the named evidence.
    Derived { from: String },
    /// Tenet observed it in the code.
    Observed {},
    /// A pack shipped it.
    Pack {},
    /// A person stated it. A clause with no source line has neither author nor date.
    Stated {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        by: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        on: Option<String>,
    },
}
