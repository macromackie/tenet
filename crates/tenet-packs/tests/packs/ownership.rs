//! Who owns each synced file: what sync replaces, what it keeps for the project, and what it
//! removes.

use std::fs;

use tempfile::TempDir;
use tenet_packs::{Catalog, PackFile, PackSync, Removed};

use crate::{
    demo::read_demo_files,
    project::{DOCS, FILES, Outcome, build_project, read, run, sync_demo_project, write},
};

/// The demo pack's one check.
const CHECK: &str = "demo/contracts/demo-files/assets/checks/final-newline.check";

/// The demo pack after `change` edits its files.
fn build_changed_catalog(change: impl FnOnce(&mut Vec<PackFile>)) -> Outcome<Catalog> {
    let mut files = read_demo_files();
    change(&mut files);
    Ok(Catalog::new(files)?)
}

/// Replace the bytes of the file at `path` with `text`.
fn replace(files: &mut [PackFile], path: &str, text: &str) {
    if let Some(file) = files.iter_mut().find(|file| file.path == path) {
        file.bytes = text.as_bytes().to_vec();
    }
}

/// The demo pack with a sharper check and a reworded `demo-files` document.
fn build_sharper_catalog() -> Outcome<Catalog> {
    let path = "demo/contracts/demo-files/CONTRACT.md";
    let shipped = read_demo_files()
        .into_iter()
        .find(|file| file.path == path)
        .ok_or("the demo pack has no demo-files document")?;
    let text = String::from_utf8(shipped.bytes)?.replace("naive line counting", "line counting");
    build_changed_catalog(|files| {
        replace(files, CHECK, "A sharper check.\n");
        replace(files, path, &text);
    })
}

/// Covers `packs: sync-replaces-a-synced-contract-s-contract-md-checks-cases-and`.
#[test]
fn sync_replaces_the_shipped_document_and_checks_and_removes_stray_checks() {
    let (temp, project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let stray = format!("{FILES}/assets/checks/stray.check");
    write(temp.path(), &stray, "Not shipped.\n");
    let unchanged = run(&Catalog::new(read_demo_files()).unwrap(), &project).unwrap();
    assert_eq!(unchanged.updated, ["demo-files"]);
    assert!(!temp.path().join(stray).exists(), "a stray check stays");
    let newer = build_sharper_catalog().unwrap();
    let sync = run(&newer, &project).unwrap();
    assert_eq!(sync.updated, ["demo-files"]);
    assert!(sync.kept.is_empty(), "{sync:?}");
    let check = format!("{FILES}/assets/checks/final-newline.check");
    assert_eq!(read(temp.path(), &check), "A sharper check.\n");
    let document = read(temp.path(), &format!("{FILES}/CONTRACT.md"));
    assert!(document.contains("breaks line counting"), "{document:?}");
    assert_eq!(run(&newer, &project).unwrap(), PackSync::default());
}

/// Covers `packs: sync-replaces-a-synced-contract-s-contract-md-checks-cases-and`.
#[test]
fn sync_never_touches_notes_or_questions() {
    let (temp, project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let notes = "## Learned\n\n- Generated files end without a newline.\n";
    let questions = "{\"questions\": [], \"schema\": \"tenet.questions/1\"}\n";
    write(temp.path(), &format!("{FILES}/assets/notes.md"), notes);
    write(
        temp.path(),
        &format!("{FILES}/assets/questions.json"),
        questions,
    );
    let sync = run(&build_sharper_catalog().unwrap(), &project).unwrap();
    assert_eq!(sync.updated, ["demo-files"]);
    assert_eq!(
        read(temp.path(), &format!("{FILES}/assets/notes.md")),
        notes
    );
    let written = read(temp.path(), &format!("{FILES}/assets/questions.json"));
    assert_eq!(written, questions);
}

/// Covers `packs: sync-replaces-a-synced-contract-s-contract-md-checks-cases-and`.
#[test]
fn a_synced_cases_file_keeps_the_shipped_bytes() {
    let (temp, _project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let name = "every-demo-file-ends-with-a-newline";
    let shipped = read_demo_files()
        .into_iter()
        .find(|file| file.path == format!("demo/contracts/demo-files/assets/cases/{name}.json"))
        .unwrap();
    let written = fs::read(
        temp.path()
            .join(FILES)
            .join(format!("assets/cases/{name}.json")),
    )
    .unwrap();
    assert_eq!(written, shipped.bytes);
    assert_eq!(
        read(
            temp.path(),
            &format!("{FILES}/assets/cases/{name}/holds/a.demo")
        ),
        "one\n"
    );
}

/// Covers `packs: a-synced-contract-md-that-was-edited-by-hand-is-never-replaced`.
#[test]
fn a_contract_edited_by_hand_is_kept_as_it_is() {
    let (temp, project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let path = format!("{FILES}/CONTRACT.md");
    let edited = format!(
        "{}\n## Generated demo files are exempt.\n",
        read(temp.path(), &path)
    );
    write(temp.path(), &path, &edited);
    let newer = build_changed_catalog(|files| replace(files, CHECK, "A sharper check.\n")).unwrap();
    let sync = run(&newer, &project).unwrap();
    assert_eq!(sync.kept, ["demo-files"]);
    assert!(sync.updated.is_empty());
    assert_eq!(read(temp.path(), &path), edited);
    assert_eq!(
        read(
            temp.path(),
            &format!("{FILES}/assets/checks/final-newline.check")
        ),
        "The check of the demo pack. The sync tests copy it and never run it.\n"
    );
}

/// Covers `packs: a-synced-contract-md-that-was-edited-by-hand-is-never-replaced`.
#[test]
fn a_project_contract_that_holds_the_name_or_the_folder_is_never_replaced() {
    let temp = TempDir::new().unwrap();
    write(temp.path(), "src/a.demo", "one\n");
    let own = "---\nname: demo-files\ndescription: Ours.\ngoverns: \"**\"\n---\n\n# Ours\n";
    write(temp.path(), "src/.contracts/demo-files/CONTRACT.md", own);
    write(temp.path(), "docs/guide.md", "# Guide\n");
    write(
        temp.path(),
        &format!("{DOCS}/CONTRACT.md"),
        "not a contract\n",
    );
    let sync = run(
        &Catalog::new(read_demo_files()).unwrap(),
        &build_project(temp.path(), false),
    )
    .unwrap();
    assert_eq!(sync.kept, ["demo-docs", "demo-files"]);
    assert!(!temp.path().join(FILES).exists());
    assert_eq!(
        read(temp.path(), &format!("{DOCS}/CONTRACT.md")),
        "not a contract\n"
    );
}

/// Covers `packs: a-pack-contract-that-no-longer-applies-or-that-the-pack-dropped`.
#[test]
fn a_contract_the_pack_dropped_is_removed_when_unedited() {
    let (temp, project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let newer = build_changed_catalog(|files| {
        files.retain(|file| !file.path.starts_with("demo/contracts/demo-docs/"));
    })
    .unwrap();
    let sync = run(&newer, &project).unwrap();
    assert_eq!(
        sync.removed,
        [Removed {
            name: "demo-docs".to_owned(),
            notes: None,
        }]
    );
    assert!(!temp.path().join(DOCS).exists());
    assert!(temp.path().join(FILES).exists());
}

/// Covers `packs: a-pack-contract-that-no-longer-applies-or-that-the-pack-dropped`.
#[test]
fn a_contract_that_no_longer_applies_is_removed_and_notes_with_content_stay() {
    let (temp, project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let notes = "## Learned\n\n- Docs live in the wiki now.\n";
    write(temp.path(), &format!("{DOCS}/assets/notes.md"), notes);
    write(temp.path(), &format!("{FILES}/assets/notes.md"), "\n");
    fs::remove_dir_all(temp.path().join("docs")).unwrap();
    fs::remove_dir_all(temp.path().join("src")).unwrap();
    let sync = run(&Catalog::new(read_demo_files()).unwrap(), &project).unwrap();
    assert_eq!(
        sync.removed,
        [
            Removed {
                name: "demo-docs".to_owned(),
                notes: Some(DOCS.to_owned()),
            },
            Removed {
                name: "demo-files".to_owned(),
                notes: None,
            },
        ]
    );
    assert!(!temp.path().join(FILES).exists());
    assert!(!temp.path().join(DOCS).join("CONTRACT.md").exists());
    assert!(!temp.path().join(DOCS).join("assets/checks").exists());
    assert_eq!(read(temp.path(), &format!("{DOCS}/assets/notes.md")), notes);
}

/// Covers `packs: a-pack-contract-that-no-longer-applies-or-that-the-pack-dropped`.
#[test]
fn an_edited_contract_that_no_longer_applies_is_kept() {
    let (temp, project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let path = format!("{DOCS}/CONTRACT.md");
    let edited = format!(
        "{}\n## Every doc links to its owner.\n",
        read(temp.path(), &path)
    );
    write(temp.path(), &path, &edited);
    fs::remove_dir_all(temp.path().join("docs")).unwrap();
    let sync = run(&Catalog::new(read_demo_files()).unwrap(), &project).unwrap();
    assert_eq!(sync.kept, ["demo-docs"]);
    assert!(sync.removed.is_empty());
    assert_eq!(read(temp.path(), &path), edited);
}
