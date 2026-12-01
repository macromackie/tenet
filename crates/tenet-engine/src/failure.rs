use tenet_contracts::Problem;
use tenet_report::{DocumentProblem, Failure};
use tenet_worker::{ErrorCode, JobError, MINIMUM_NODE, WorkerError};

/// What to do after a failure that is Tenet's own bug.
const REPORT_BUG: &str =
    "Run the command again. If it fails again, report this message as a bug in Tenet.";

/// A failure with a stable code, a message that says what failed and where, and what to do.
pub(crate) fn build_failure(code: &str, message: String, help: &str) -> Box<Failure> {
    Box::new(Failure {
        code: code.to_owned(),
        document: None,
        help: Some(help.to_owned()),
        message,
    })
}

/// The failure for a file Tenet could not read or write, drawn with its offending line when the
/// problem names one.
pub(crate) fn build_document_failure(problem: &Problem) -> Box<Failure> {
    let help = problem
        .help
        .clone()
        .unwrap_or_else(|| "Fix the file, then run the command again.".to_owned());
    let (document, message) = match problem.line {
        Some(line) => {
            let located = DocumentProblem {
                column: problem.column,
                label: None,
                line,
                path: problem.path.clone(),
            };
            (Some(located), problem.message.clone())
        },
        None => (None, render_problem_line(problem)),
    };
    Box::new(Failure {
        code: "document".to_owned(),
        document,
        help: Some(help),
        message,
    })
}

/// The failure for a job the worker ended with `ok: false`.
pub(crate) fn build_job_failure(error: &JobError) -> Box<Failure> {
    let (code, help) = match error.code {
        ErrorCode::BadRequest | ErrorCode::Internal | ErrorCode::Protocol => {
            (name_code(error.code), REPORT_BUG.to_owned())
        },
        ErrorCode::Budget => {
            (
                "budget",
                "Raise the budget with --budget, then run the command again.".to_owned(),
            )
        },
        ErrorCode::Cancelled => ("cancelled", "Run the command again.".to_owned()),
        ErrorCode::NoModel => {
            (
                "no_model",
                "Set OPENROUTER_API_KEY, then run the command again.".to_owned(),
            )
        },
        ErrorCode::Provider => {
            (
                "provider",
                "The model provider failed. Run the command again later.".to_owned(),
            )
        },
        ErrorCode::SandboxUnavailable => {
            (
                "sandbox_unavailable",
                "Install bubblewrap 0.7 or later, or run Tenet where Docker is available."
                    .to_owned(),
            )
        },
    };
    build_failure(code, error.message.clone(), &help)
}

/// The failure for a worker event that breaks a rule of the protocol. The event is not applied,
/// and every other event still is.
pub(crate) fn build_protocol_failure(message: String) -> Box<Failure> {
    build_failure("protocol", message, REPORT_BUG)
}

/// One line for a located problem, for a notice.
pub(crate) fn render_problem_line(problem: &Problem) -> String {
    problem.to_string()
}

/// The failure for a worker that could not start or broke the protocol.
pub(crate) fn build_worker_failure(error: &WorkerError) -> Box<Failure> {
    let install = format!(
        "Install Node {MINIMUM_NODE} or later from https://nodejs.org and put it first on PATH."
    );
    let (code, help) = match error {
        WorkerError::Broken { .. } => ("worker_broken", REPORT_BUG.to_owned()),
        WorkerError::NoCache => {
            (
                "no_cache",
                "Set HOME or XDG_CACHE_HOME to a folder outside the project.".to_owned(),
            )
        },
        WorkerError::NodeMissing => ("node_missing", install),
        WorkerError::NodeTooOld { .. } => ("node_too_old", install),
        WorkerError::NodeUnreadable { .. } => ("node_unreadable", install),
        WorkerError::Request { .. } => ("worker_request", REPORT_BUG.to_owned()),
        WorkerError::Spawn { .. } => {
            (
                "worker_spawn",
                "Check that `node --version` runs, then run the command again.".to_owned(),
            )
        },
        WorkerError::Stage { .. } => {
            (
                "worker_stage",
                "Check that the user cache folder is writable.".to_owned(),
            )
        },
    };
    build_failure(code, error.to_string(), &help)
}

/// The snake case name of a worker's error code.
const fn name_code(code: ErrorCode) -> &'static str {
    match code {
        ErrorCode::BadRequest => "bad_request",
        ErrorCode::Budget => "budget",
        ErrorCode::Cancelled => "cancelled",
        ErrorCode::Internal => "internal",
        ErrorCode::NoModel => "no_model",
        ErrorCode::Protocol => "protocol",
        ErrorCode::Provider => "provider",
        ErrorCode::SandboxUnavailable => "sandbox_unavailable",
    }
}

/// The failure for a problem, for use with `map_err`.
#[expect(
    clippy::needless_pass_by_value,
    reason = "`map_err` passes the problem by value."
)]
pub(crate) fn from_problem(problem: Problem) -> Box<Failure> {
    build_document_failure(&problem)
}
