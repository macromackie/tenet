//! The screens of a failure of Tenet itself.

use tenet_report::{Command, DocumentProblem, Failure, Report};

use super::Sources;
use crate::build::{build_sources, report};

pub(crate) fn build_document_failure() -> Report {
    Report {
        failure: Some(Failure {
            code: "document".to_owned(),
            document: Some(DocumentProblem {
                column: Some(1),
                label: Some("did you mean `governs`?".to_owned()),
                line: 4,
                path: "packages/api/.contracts/api-timeouts/CONTRACT.md".to_owned(),
            }),
            help: Some("Fix the file, then run the command again.".to_owned()),
            message: "Unknown key `govern` in the frontmatter.".to_owned(),
        }),
        ..report(Command::Check, 9)
    }
}

pub(crate) fn build_contract_source() -> Sources {
    build_sources(&[(
        "packages/api/.contracts/api-timeouts/CONTRACT.md",
        1,
        &[
            "---",
            "name: api-timeouts",
            "description: Timeouts of the API client.",
            "govern:",
            "  - src/**",
        ],
    )])
}

pub(crate) fn build_worker_failure() -> Report {
    Report {
        failure: Some(Failure {
            code: "sandbox_unavailable".to_owned(),
            document: None,
            help: Some(
                "Install bubblewrap 0.7 or later, or run Tenet where Docker is available."
                    .to_owned(),
            ),
            message: "The sandbox could not start, so no check ran.".to_owned(),
        }),
        ..report(Command::Check, 9)
    }
}
