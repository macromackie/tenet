//! Reading and checking packs: the embedded packs and malformed test packs.

use std::{
    fs,
    io,
    path::{Path, PathBuf},
};

use tempfile::TempDir;
use tenet_contracts::{Problem, Project, Source, StateDirectory, list_files, parse_document};
use tenet_packs::{Catalog, PackFile, sync_packs};

use crate::demo::read_demo_files;

/// The demo pack with the file at `path` replaced by `text`, or added when it is missing.
fn with_file(path: &str, text: &str) -> Vec<PackFile> {
    let mut files: Vec<PackFile> = read_demo_files()
        .into_iter()
        .filter(|file| file.path != path)
        .collect();
    files.push(PackFile {
        bytes: text.as_bytes().to_vec(),
        path: path.to_owned(),
    });
    files
}

/// Covers `packs: a-pack-is-a-folder-with-pack-toml-and-a-contracts-folder-of`.
#[test]
fn a_pack_folder_with_pack_toml_and_contract_folders_loads() {
    let catalog = Catalog::new(read_demo_files()).unwrap();
    assert_eq!(catalog.detect(&["src/a.demo".to_owned()]), ["demo@1"]);
    assert!(catalog.detect(&["src/a.ts".to_owned()]).is_empty());
}

/// Covers `packs: a-pack-is-a-folder-with-pack-toml-and-a-contracts-folder-of`.
#[test]
fn a_file_outside_pack_toml_and_contracts_is_refused() {
    let problem = Catalog::new(with_file("demo/README.md", "# Demo\n")).unwrap_err();
    assert_eq!(problem.path, "demo/README.md");
    let notes = "demo/contracts/demo-docs/assets/notes.md";
    assert_eq!(
        Catalog::new(with_file(notes, "Notes.\n")).unwrap_err().path,
        notes
    );
}

/// Covers `packs: a-pack-is-a-folder-with-pack-toml-and-a-contracts-folder-of`.
#[test]
fn a_pack_contract_is_an_ordinary_contract_whose_clauses_all_come_from_the_pack() {
    let path = "demo/contracts/demo-docs/CONTRACT.md";
    let stated = "---\nname: demo-docs\ndescription: Docs.\ngoverns: \"docs/**\"\n---\n\n# Demo \
                  docs\n\n## Every doc has a title.\n\nStated by @macromackie on 2026-11-30.\n";
    let problem = Catalog::new(with_file(path, stated)).unwrap_err();
    assert_eq!((problem.path.as_str(), problem.line), (path, Some(9)));
    let stamped = "---\nname: demo-docs\ndescription: Docs.\ngoverns: \"docs/**\"\npack: \
                   demo@1\n---\n\n# Demo docs\n";
    let _refused_1: Problem = Catalog::new(with_file(path, stamped)).unwrap_err();
    let misnamed = "---\nname: other\ndescription: Docs.\ngoverns: \"docs/**\"\n---\n\n# Docs\n";
    let _refused_2: Problem = Catalog::new(with_file(path, misnamed)).unwrap_err();
}

/// Covers `packs: a-pack-is-a-folder-with-pack-toml-and-a-contracts-folder-of`.
#[test]
fn a_cases_file_must_name_a_clause_and_ship_its_trees() {
    let path = "demo/contracts/demo-docs/assets/cases/no-such-clause.json";
    let cases = "{\"cases\": [], \"clause\": \"no-such-clause\", \"schema\": \"tenet.cases/1\"}";
    assert_eq!(Catalog::new(with_file(path, cases)).unwrap_err().path, path);
    let titled = "demo/contracts/demo-docs/assets/cases/every-doc-has-a-title.json";
    let missing = "{\"cases\": [{\"expected\": \"holds\", \"kind\": \"good\", \"name\": \"ok\", \
                   \"tree\": \"cases/every-doc-has-a-title/ok\", \"why\": \"Fine.\"}], \
                   \"clause\": \"every-doc-has-a-title\", \"schema\": \"tenet.cases/1\"}";
    let problem = Catalog::new(with_file(titled, missing)).unwrap_err();
    assert!(problem.message.contains("missing tree"), "{problem:?}");
    let escaping = missing.replace("cases/every-doc-has-a-title/ok", "checks/../cases/x");
    let escaped = Catalog::new(with_file(titled, &escaping)).unwrap_err();
    assert!(
        escaped.message.contains("not a folder under `cases/`"),
        "{escaped:?}"
    );
}

/// Covers `packs: a-pack-is-a-folder-with-pack-toml-and-a-contracts-folder-of`.
#[test]
fn a_manifest_names_its_folder_and_a_major_version() {
    let path = "demo/pack.toml";
    let bad_version =
        "description = \"D.\"\ndetect = [\"**/*.demo\"]\nname = \"demo\"\nversion = \"1.2\"\n";
    let _refused_3: Problem = Catalog::new(with_file(path, bad_version)).unwrap_err();
    let bad_name =
        "description = \"D.\"\ndetect = [\"**/*.demo\"]\nname = \"other\"\nversion = \"1\"\n";
    let _refused_4: Problem = Catalog::new(with_file(path, bad_name)).unwrap_err();
    let unknown = "color = \"red\"\ndescription = \"D.\"\ndetect = [\"**/*.demo\"]\nname = \
                   \"demo\"\nversion = \"1\"\n";
    let _refused_5: Problem = Catalog::new(with_file(path, unknown)).unwrap_err();
}

/// Covers `packs: packs-are-embedded-in-the-tenet-binary`.
#[test]
fn the_binary_carries_the_typescript_pack_and_every_contract_parses() {
    let catalog = Catalog::read_embedded().unwrap();
    assert_eq!(
        catalog.detect(&["src/index.ts".to_owned()]),
        ["typescript@1"]
    );
    let root = env!("CARGO_MANIFEST_DIR");
    let contracts = format!("{root}/../../packs/typescript/contracts");
    let mut count = 0_usize;

    for entry in fs::read_dir(contracts).unwrap() {
        let folder = entry.unwrap().path();
        let name = folder.file_name().unwrap().to_str().unwrap().to_owned();
        let text = fs::read_to_string(folder.join("CONTRACT.md")).unwrap();
        let document = parse_document(&format!("{name}/CONTRACT.md"), &text).unwrap();
        assert!(!document.clauses.is_empty(), "{name:?} has no clause");
        assert!(
            document
                .clauses
                .iter()
                .all(|clause| clause.source == Source::Pack {})
        );
        count = count.saturating_add(1);
    }

    assert!(count >= 5, "the pack has {count:?} contracts");
}

/// The files of one synced contract that must equal a file of the pack, as `(synced, pack)`: the
/// helper index, when the contract has checks, and every cases file.
fn list_synced_pairs(
    synced: &Path,
    source: &Path,
    lib: &Path,
) -> io::Result<Vec<(PathBuf, PathBuf)>> {
    let mut pairs = Vec::new();

    // Only a contract with checks gets the pack's helpers.
    if source.join("assets/checks").is_dir() {
        pairs.push((
            synced.join("assets/checks/lib/index.mjs"),
            lib.join("index.mjs"),
        ));
    }

    for entry in fs::read_dir(source.join("assets/cases"))? {
        let path = entry?.path();

        if path
            .extension()
            .is_some_and(|extension| extension == "json")
            && let Some(file) = path.file_name()
        {
            pairs.push((synced.join("assets/cases").join(file), path.clone()));
        }
    }

    Ok(pairs)
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn the_typescript_pack_syncs_into_a_typescript_project_with_its_cases_byte_for_byte() {
    let temp = TempDir::new().unwrap();
    fs::create_dir_all(temp.path().join("src")).unwrap();
    fs::write(temp.path().join("src/index.ts"), "export const ONE = 1;\n").unwrap();
    let project = Project {
        is_private: false,
        root: temp.path().to_path_buf(),
        state: StateDirectory::resolve(temp.path(), None),
    };
    let files = list_files(temp.path(), &project.state.path).unwrap();
    let sync = sync_packs(&project, &files).unwrap();
    assert_eq!(sync.configured, ["typescript@1"]);
    assert!(sync.added.len() >= 5, "{sync:?}");
    let pack = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packs/typescript");

    let with_cases = sync
        .added
        .iter()
        .map(|name| (name, pack.join("contracts").join(name)))
        .filter(|(_, source)| source.join("assets/cases").is_dir());

    for (name, source) in with_cases {
        let synced = temp.path().join(".contracts").join(name);

        for (copy, original) in list_synced_pairs(&synced, &source, &pack.join("lib")).unwrap() {
            assert_eq!(
                fs::read(&copy).unwrap(),
                fs::read(&original).unwrap(),
                "{copy:?}"
            );
        }
    }
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn the_typescript_pack_is_detected_exactly_where_its_contracts_govern_a_file() {
    let samples: [(&[&str], bool); 7] = [
        (&["src/app.tsx", "tsconfig.json"], true),
        (&["tsconfig.json"], false),
        (
            &["src/types.d.ts", "src/more.d.mts", "src/old.d.cts"],
            false,
        ),
        (&["src/app.tsx", "src/index.ts"], true),
        (&["src/index.mts"], true),
        (&["src/index.cts"], true),
        (&["vite.config.ts"], true),
    ];

    for (files, expected) in samples {
        let temp = TempDir::new().unwrap();

        for file in files {
            let path = temp.path().join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "export const ONE = 1;\n").unwrap();
        }

        let project = Project {
            is_private: false,
            root: temp.path().to_path_buf(),
            state: StateDirectory::resolve(temp.path(), None),
        };
        let listed = list_files(temp.path(), &project.state.path).unwrap();
        let sync = sync_packs(&project, &listed).unwrap();
        assert_eq!(!sync.configured.is_empty(), expected, "{files:?}");
        assert_eq!(!sync.added.is_empty(), expected, "{files:?}");
    }
}
