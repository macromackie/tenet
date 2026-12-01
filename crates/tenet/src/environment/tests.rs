//! The environment, read once.

use std::{ffi::OsString, path::PathBuf};

use super::Environment;

fn read(vars: &[(&str, &str)]) -> Environment {
    Environment::read(
        vars.iter()
            .map(|(name, value)| (OsString::from(name), OsString::from(value))),
    )
}

/// Covers `clause-state: without-a-model-key-a-clause-that-needs-reading-is-unverified`.
#[test]
fn a_model_key_is_present_when_openrouter_api_key_is_set() {
    assert!(read(&[("OPENROUTER_API_KEY", "sk-test")]).has_model_key);
    assert!(!read(&[]).has_model_key);
    assert!(!read(&[("OPENROUTER_API_KEY", "")]).has_model_key);
}

/// Covers `report: color-is-used-only-when-standard-output-is-a-terminal-and-no`.
#[test]
fn no_color_term_and_locale_are_read() {
    let set = read(&[("NO_COLOR", "1"), ("TERM", "dumb"), ("LANG", "en_US.UTF-8")]);
    assert!(set.screen.has_no_color);
    assert!(set.screen.is_dumb_terminal);
    assert!(set.screen.is_utf8);
    let unset = read(&[("LANG", "C"), ("LC_ALL", "C.utf8")]);
    assert!(!unset.screen.has_no_color);
    assert!(!unset.screen.is_dumb_terminal);
    assert!(unset.screen.is_utf8);
    assert!(!read(&[("LANG", "C")]).screen.is_utf8);
}

/// Covers `commands: in-a-github-pull-request-run-tenet-check-also-writes-the-pull`.
#[test]
fn settings_and_pull_request_variables_are_read() {
    let environment = read(&[
        ("GITHUB_STEP_SUMMARY", "/run/summary.md"),
        ("TENET_COMMENT_FILE", "/run/comment.md"),
        ("TENET_KEEPER_MODEL", "keeper/model"),
        ("TENET_STATE_DIR", "/state"),
    ]);
    assert_eq!(
        environment.github.step_summary,
        Some(PathBuf::from("/run/summary.md"))
    );
    assert_eq!(
        environment.github.comment_file,
        Some(PathBuf::from("/run/comment.md"))
    );
    assert_eq!(environment.models.keeper.as_deref(), Some("keeper/model"));
    assert_eq!(environment.models.lead, None);
    assert_eq!(environment.state_directory, Some(PathBuf::from("/state")));
}
