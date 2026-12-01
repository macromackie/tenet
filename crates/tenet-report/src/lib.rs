//! The report value every command builds, and its three renderings.
//!
//! A command builds one [`Report`]. [`render_terminal`], [`render_json`] and
//! [`render_pull_request`] draw it, [`render_question`] draws one question of `tenet review`, and
//! [`exit_code`] gives the process exit code. Nothing here reads a file or opens a stream: source
//! lines arrive through [`SourceLines`].

extern crate alloc;

mod clean;
mod exit;
mod json;
mod markdown;
mod report;
mod source;
mod terminal;

pub use exit::exit_code;
pub use json::{render_json, report_schema};
pub use markdown::render_pull_request;
pub use report::{
    Action,
    Change,
    ClauseEdit,
    ClauseReport,
    Command,
    ContractReport,
    DocumentProblem,
    Failure,
    FileOutcome,
    FindingReport,
    FixedClause,
    Funnel,
    Next,
    Patch,
    PatchedFile,
    Piece,
    Project,
    QuestionReport,
    Report,
    ReportSchema,
    Split,
    Summary,
};
pub use source::{NoSources, SourceLines};
pub use terminal::{Terminal, render_question, render_terminal};
