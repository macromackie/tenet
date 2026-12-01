mod contract;
mod work;

pub use contract::{ClauseReport, ContractReport, FindingReport, QuestionReport};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tenet_contracts::Answer;
pub use work::{
    Action,
    Change,
    ClauseEdit,
    FileOutcome,
    FixedClause,
    Funnel,
    Patch,
    PatchedFile,
    Piece,
    Split,
};

/// The command that built a report.
#[derive(
    Clone, Copy, Debug, Deserialize, Eq, Hash, JsonSchema, Ord, PartialEq, PartialOrd, Serialize,
)]
#[serde(rename_all = "snake_case")]
pub enum Command {
    Ask,
    Check,
    Fix,
    Home,
    Improve,
    Require,
    Review,
    Scan,
}

/// The fixed `schema` value of a report, `tenet.report/1`.
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
pub enum ReportSchema {
    #[default]
    #[serde(rename = "tenet.report/1")]
    V1,
}

impl Report {
    /// The report of a run of `command` on `project` that did nothing: every list empty, every
    /// option absent and a zero summary.
    #[inline]
    #[must_use]
    pub fn new(command: Command, project: Project) -> Self {
        Self {
            answer: None,
            changes: Vec::new(),
            command,
            contracts: Vec::new(),
            failure: None,
            funnel: None,
            next: Vec::new(),
            notices: Vec::new(),
            patch: None,
            pieces: Vec::new(),
            project,
            questions: Vec::new(),
            schema: ReportSchema::V1,
            summary: Summary::default(),
        }
    }
}

/// A malformed file that Tenet could not read, located at a line. Lines and columns are
/// 1-based. The problem is underlined from its column to the end of the line.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentProblem {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub line: usize,
    pub path: String,
}

/// Tenet itself failed. `code` is a stable snake case name, `message` says what failed, and
/// `help` says what to do.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Failure {
    pub code: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document: Option<DocumentProblem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub help: Option<String>,
    pub message: String,
}

/// A command to run next, and why.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Next {
    pub command: String,
    pub why: String,
}

/// The project a report is about. `root` is the absolute project root, `contracts` the number
/// of contracts and `packs` the configured packs.
#[derive(Clone, Debug, Deserialize, Eq, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Project {
    pub contracts: usize,
    pub name: String,
    pub packs: Vec<String>,
    pub root: String,
}

/// The one value every command builds.
///
/// The terminal, JSON and pull request renderings are
/// produced from it alone. `notices` are things the reader should know that are not about a
/// clause, such as a missing Node or sandbox.
#[derive(Clone, Debug, Deserialize, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Report {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answer: Option<Answer>,
    pub changes: Vec<Change>,
    pub command: Command,
    pub contracts: Vec<ContractReport>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure: Option<Failure>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub funnel: Option<Funnel>,
    pub next: Vec<Next>,
    pub notices: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patch: Option<Patch>,
    pub pieces: Vec<Piece>,
    pub project: Project,
    pub questions: Vec<QuestionReport>,
    pub schema: ReportSchema,
    pub summary: Summary,
}

/// The counts of a run. `catch_rate` and `script_share` are shares from 0 to 1, absent until
/// known.
#[derive(Clone, Copy, Debug, Default, Deserialize, JsonSchema, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Summary {
    pub by_reading: usize,
    pub by_script: usize,
    pub cached: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catch_rate: Option<f64>,
    pub cost_usd: f64,
    pub duration_ms: u64,
    pub holds: usize,
    pub questions: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub script_share: Option<f64>,
    pub unverified: usize,
    pub violated: usize,
}
