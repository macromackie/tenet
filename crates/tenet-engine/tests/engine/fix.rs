//! `tenet fix` and `--private`.

use serde_json::{Value, json};
use tenet_contracts::hash_text;
use tenet_report::{FileOutcome, Report};

use crate::support::{
    Fixture,
    Options,
    build_clause_event,
    build_done_event,
    build_quiet_listener,
    keep_going,
};

const FOLDER: &str = "billing/.contracts/refunds";
const SENTENCE: &str = "A refund never exceeds its charge.";

/// A project whose one clause has a cached `violated` verdict.
#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
pub(crate) async fn build_violated_project(options: Options) -> Fixture {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "ceil\n");
    fixture.write("billing/src/ledger.ts", "ledger\n");
    fixture.write("billing/src/taken.ts", "already here\n");
    fixture.write_contract(
        FOLDER,
        "src/**",
        &[(SENTENCE, "Stated by @macromackie on 2026-11-30.")],
    );
    fixture.write_receipt(FOLDER, &[(SENTENCE, "script")]);
    let mut failed = build_clause_event("refunds", SENTENCE, "violated", "script");
    failed["findings"] =
        json!([{"path": "billing/src/refund.ts", "line": 1, "label": "rounds up"}]);
    fixture.write_events(&[failed, build_done_event()]);
    let report = fixture
        .build_engine(options)
        .check(&[], true, &mut build_quiet_listener(), &keep_going())
        .await;
    assert_eq!(report.summary.violated, 1, "{report:?}");
    fixture
}

fn patch(files: &Value) -> Value {
    let clause = tenet_contracts::derive_clause_id(SENTENCE);
    json!({"event": "patch", "fixes": [{"contract": "refunds", "clause": clause}],
        "files": files, "accepted_by": ["refunds"], "diff": "-ceil\n+floor\n"})
}

#[expect(
    clippy::unwrap_used,
    reason = "Test helpers stop the test loudly at the first thing that goes wrong."
)]
fn find_outcome(report: &Report, path: &str) -> FileOutcome {
    let patched = report.patch.as_ref().unwrap();
    patched
        .files
        .iter()
        .find(|file| file.path == path)
        .unwrap()
        .outcome
}

/// Covers `commands: tenet-fix-applies-a-patch-only-when-the-file-it-was-made-from-is`.
///
/// A file whose hash matches is written, a new file is created, and a changed file or an
/// existing file the patch thinks is new is left alone and reported.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn fix_applies_only_files_that_are_unchanged() {
    let fixture = build_violated_project(Options::default()).await;
    let ceil = hash_text("ceil\n");
    let older = hash_text("an older ledger\n");
    fixture.write_events(&[
        patch(&json!([
            {"path": "billing/src/refund.ts", "content": "floor\n", "original": ceil},
            {"path": "billing/src/ledger.ts", "content": "lost\n", "original": older},
            {"path": "billing/src/cap.ts", "content": "cap\n", "original": null},
            {"path": "billing/src/taken.ts", "content": "lost\n", "original": null},
        ])),
        build_done_event(),
    ]);
    let report = fixture
        .build_engine(Options::default())
        .run_fix(Some("refunds"), &mut build_quiet_listener(), &keep_going())
        .await;
    let request = fixture.request().unwrap();
    assert_eq!(
        request["payload"]["targets"][0]["findings"][0]["label"],
        json!("rounds up"),
        "{request:?}"
    );
    let paths = ["refund", "cap", "ledger", "taken"].map(|name| format!("billing/src/{name}.ts"));
    let texts = paths.clone().map(|path| fixture.read(&path));
    assert_eq!(
        texts,
        ["floor\n", "cap\n", "ledger\n", "already here\n"],
        "unchanged, new, changed and existing files"
    );
    let outcomes = paths.map(|path| find_outcome(&report, &path));
    assert_eq!(
        outcomes,
        [
            FileOutcome::Applied,
            FileOutcome::Created,
            FileOutcome::LeftAlone,
            FileOutcome::LeftAlone
        ],
        "{report:?}"
    );
    assert!(
        report.next.iter().any(|next| next.command == "tenet check"),
        "{:?}",
        report.next
    );
}

/// Covers `commands: tenet-fix-applies-a-patch-only-when-the-file-it-was-made-from-is`.
///
/// With no known violation, fix starts no worker and says to check first.
#[tokio::test]
async fn fix_without_a_known_violation_starts_no_worker() {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "floor\n");
    fixture.write_contract(
        FOLDER,
        "src/**",
        &[(SENTENCE, "Stated by @macromackie on 2026-11-30.")],
    );
    let report = fixture
        .build_engine(Options::default())
        .run_fix(None, &mut build_quiet_listener(), &keep_going())
        .await;
    assert!(fixture.request().is_none(), "a worker ran");
    assert_eq!(
        report.next.first().map(|next| next.command.as_str()),
        Some("tenet check"),
        "{report:?}"
    );
}

/// A scan of the whole project with `--private`, on the events the fixture holds.
async fn scan_privately(fixture: &Fixture) -> Report {
    let options = Options {
        is_private: true,
        ..Options::default()
    };
    fixture
        .build_engine(options)
        .scan(
            &[],
            true,
            Vec::new(),
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await
}

/// Covers `commands: private-keeps-every-tenet-file-under-the-state-directory-and`.
///
/// A private scan writes its contract, receipt and question under the state directory, and the
/// tree outside it is unchanged.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn private_writes_only_under_the_state_directory() {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "floor\n");
    let before = fixture.take_snapshot();
    let private = format!(".tenet/private/{FOLDER}");
    let create = json!({"event": "contract", "name": "refunds", "change": {"create": {
        "name": "refunds", "dir": private, "description": "Refunds.", "governs": ["src/**"], "title": "Refunds",
        "clauses": [{"sentence": SENTENCE, "source": {"type": "observed"}}]}}});
    let clause = tenet_contracts::derive_clause_id(SENTENCE);
    let receipt = json!({"event": "receipt", "contract": "refunds", "clause": clause,
        "entry": {"sentence": hash_text(SENTENCE), "checks": [], "settled_by": "none"}});
    let question = json!({"event": "question", "contract": "refunds", "question": {"id": "q-00000000",
        "kind": "new_clause", "asked_by": "lead", "text": "Is a refund ever negative?",
        "options": [{"key": "n", "label": "never", "effect": {"do": "state", "sentence": "A refund is never negative."}}]}});
    fixture.write_events(&[create, receipt, question, build_done_event()]);
    let report = scan_privately(&fixture).await;
    assert!(report.failure.is_none(), "{report:?}");
    assert!(
        fixture
            .find_root()
            .join(&private)
            .join("CONTRACT.md")
            .is_file(),
        "{report:?}"
    );
    assert!(
        fixture
            .find_root()
            .join(&private)
            .join("assets/receipt.json")
            .is_file(),
        "{report:?}"
    );
    assert!(
        fixture
            .find_root()
            .join(&private)
            .join("assets/questions.json")
            .is_file(),
        "{report:?}"
    );
    let mut after = fixture.take_snapshot();
    after.retain(|path, _| !path.starts_with(fixture.find_root().join(".tenet")));
    assert_eq!(after, before, "the tree changed");
    let request = fixture.request().unwrap();
    assert_eq!(request["settings"]["private"], json!(true), "{request:?}");
}

/// Covers `commands: private-keeps-every-tenet-file-under-the-state-directory-and`.
///
/// A private run refuses a contract the worker placed in the tree, since its keeper would write
/// its checks there while the CLI writes its document and receipt under the state directory.
#[tokio::test]
async fn a_private_contract_placed_in_the_tree_is_refused() {
    for directory in [FOLDER, "billing/.tenet/private/billing/.contracts/refunds"] {
        let fixture = Fixture::new();
        fixture.write("billing/src/refund.ts", "floor\n");
        let create = json!({"event": "contract", "name": "refunds", "change": {"create": {
            "name": "refunds", "dir": directory, "description": "Refunds.", "governs": ["src/**"],
            "title": "Refunds", "clauses": []}}});
        fixture.write_events(&[create, build_done_event()]);
        let report = scan_privately(&fixture).await;
        let failure = report.failure.as_ref().unwrap();
        assert!(failure.message.contains("which is not"), "{report:?}");
        assert!(!fixture.find_root().join(directory).exists(), "{report:?}");
    }
}

/// Covers `commands: private-keeps-every-tenet-file-under-the-state-directory-and`.
///
/// With `--private`, `tenet fix` still changes project source.
#[tokio::test]
async fn private_fix_still_changes_source() {
    let options = Options {
        is_private: true,
        ..Options::default()
    };
    let fixture = build_violated_project(options).await;
    fixture.write_events(&[
        patch(&json!([{
            "path": "billing/src/refund.ts", "content": "floor\n", "original": hash_text("ceil\n")
        }])),
        build_done_event(),
    ]);
    drop(
        fixture
            .build_engine(options)
            .run_fix(None, &mut build_quiet_listener(), &keep_going())
            .await,
    );
    assert_eq!(
        fixture.read("billing/src/refund.ts"),
        "floor\n",
        "the source did not change"
    );
}
