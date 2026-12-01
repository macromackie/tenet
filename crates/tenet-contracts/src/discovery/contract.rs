use serde::{Deserialize, Serialize};

use crate::{Clause, Kind, Receipt};

/// A parsed contract exactly as a worker request carries it. Paths are relative to the project
/// root. `kind`, `pack`, `receipt` and `notes` are required and written as `null` when absent.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Contract {
    pub clauses: Vec<Clause>,
    pub description: String,
    #[serde(rename = "dir")]
    pub directory: String,
    pub document: String,
    pub governed: Vec<String>,
    pub governs: Vec<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub kind: Option<Kind>,
    pub name: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub notes: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub pack: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    pub receipt: Option<Receipt>,
    pub scope: String,
    pub title: String,
}
