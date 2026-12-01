use serde::{Deserialize, Serialize};

use crate::{Reshape, ShapeError};

/// A path a contract leaves alone, and why.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Exempt {
    pub path: String,
    pub reason: String,
}

/// What a fix must keep: a passing suite command, an unchanged surface, and how far it may
/// reshape code.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Fixed {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reshape: Option<Reshape>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suite: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface: Option<Surface>,
}

/// The model id of each agent role.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Models {
    pub examiner: String,
    pub keeper: String,
    pub lead: String,
}

/// The settings of one job, as the CLI sends them to the worker.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub budget_usd: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exempt: Option<Vec<Exempt>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixed: Option<Fixed>,
    #[serde(rename = "private")]
    pub is_private: bool,
    pub models: Models,
}

/// The names and paths that must not change: every file (`"all"`), or the files that match
/// these globs.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(into = "RawSurface", try_from = "RawSurface")]
pub enum Surface {
    All,
    Globs(Vec<String>),
}

/// A surface as it is written: a word or a list.
#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum RawSurface {
    Globs(Vec<String>),
    Word(String),
}

impl TryFrom<RawSurface> for Surface {
    type Error = ShapeError;

    #[inline]
    fn try_from(raw: RawSurface) -> Result<Self, Self::Error> {
        match raw {
            RawSurface::Globs(globs) => Ok(Self::Globs(globs)),
            RawSurface::Word(word) if word == "all" => Ok(Self::All),
            RawSurface::Word(_) => Err(ShapeError::Surface),
        }
    }
}

impl From<Surface> for RawSurface {
    #[inline]
    fn from(surface: Surface) -> Self {
        match surface {
            Surface::All => Self::Word("all".to_owned()),
            Surface::Globs(globs) => Self::Globs(globs),
        }
    }
}
