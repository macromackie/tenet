//! The environment a worker gets, and the model key only for a job that may call a model.

use core::{error::Error, iter};
use std::{env, ffi::OsString, fs, path::Path};

use tenet_contracts::SettledBy;
use tenet_worker::{Event, Host, Request};

use crate::{
    settings,
    workers::{build_host_with, drain, request, start_worker},
};

/// The variable names and the `PATH` a worker reported, for a job built by `edit`.
async fn run_worker_environment(
    edit: fn(&mut Request),
    host: Host,
    root: &Path,
) -> Result<(Vec<String>, String), Box<dyn Error>> {
    let mut sent = request(root)?;
    edit(&mut sent);
    let mut job = start_worker("env.mjs", host, root).await?.start(&sent)?;
    let (events, error) = drain(&mut job).await;
    assert!(error.is_none(), "{error:?}");
    let texts: Vec<String> = events
        .into_iter()
        .filter_map(|event| {
            match event {
                Event::Progress(progress) => Some(progress.text),
                Event::Answer(_)
                | Event::Clause(_)
                | Event::Contract(_)
                | Event::Cost(_)
                | Event::Done(_)
                | Event::Funnel(_)
                | Event::Patch(_)
                | Event::Piece(_)
                | Event::Question(_)
                | Event::Receipt(_)
                | Event::Wrote(_) => None,
            }
        })
        .collect();
    let names = match texts.first() {
        Some(text) => serde_json::from_str(text)?,
        None => Vec::new(),
    };
    Ok((names, texts.get(1).cloned().unwrap_or_default()))
}

/// Marks every clause of the `check` request as settled by script in its receipt.
fn settle_by_script(sent: &mut Request) {
    for contract in &mut sent.contracts {
        for entry in contract
            .receipt
            .iter_mut()
            .flat_map(|receipt| receipt.clauses.values_mut())
        {
            entry.settled_by = SettledBy::Script;
        }
    }
}

/// Leaves the request as it is.
const fn keep_request(_sent: &mut Request) {}

/// Covers `worker-protocol: the-worker-receives-the-model-key-only-for-a-job-that-may-call-a`.
///
/// The worker gets a cleared environment with the listed variables, the model key only for a
/// job that may call a model, and a `PATH` without the project's folders.
#[tokio::test]
async fn the_worker_gets_the_model_key_only_when_it_may_call_a_model() {
    let root = tempfile::tempdir().unwrap();
    let project_bin = root.path().join("bin");
    fs::create_dir_all(&project_bin).unwrap();
    let inherited = settings::read_path().unwrap();
    let path = env::join_paths(iter::once(project_bin.clone()).chain(env::split_paths(&inherited)))
        .unwrap();
    let fake = OsString::from("fake");
    let host = build_host_with(&[
        ("PATH", &path),
        ("OPENROUTER_API_KEY", &fake),
        ("OPENROUTER_BASE_URL", &fake),
        ("TENET_SANDBOX", &fake),
        ("UNRELATED_SECRET", &fake),
    ]);
    let (mixed, worker_path) = run_worker_environment(keep_request, host.clone(), root.path())
        .await
        .unwrap();

    for name in [
        "HOME",
        "OPENROUTER_API_KEY",
        "OPENROUTER_BASE_URL",
        "PATH",
        "TENET_SANDBOX",
    ] {
        assert!(
            mixed.iter().any(|found| found == name),
            "{name:?} is passed: {mixed:?}"
        );
    }

    assert!(
        !mixed.iter().any(|found| found == "UNRELATED_SECRET"),
        "{mixed:?}"
    );
    assert!(
        !worker_path.contains(&*project_bin.to_string_lossy()),
        "{worker_path:?}"
    );
    let (scripted, _) = run_worker_environment(settle_by_script, host, root.path())
        .await
        .unwrap();
    assert!(
        scripted.iter().any(|found| found == "TENET_SANDBOX"),
        "{scripted:?}"
    );
    assert!(
        !scripted.iter().any(|found| found.starts_with("OPENROUTER")),
        "a check settled by script gets no key: {scripted:?}"
    );
}
