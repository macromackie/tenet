//! Which contracts `tenet check` considers when a changed file is exempt from pack contracts.

use crate::{selection::list_considered, support::Fixture};

/// A project on a `feature` branch with `config` as its `tenet.toml`.
///
/// It holds the files `tools/lock.py` and `src/app.py`, the project contract `own-tools` and the
/// pack contracts `packs`. Every contract governs every file.
fn write_project(config: &str, packs: &[&str]) -> Fixture {
    let fixture = Fixture::new();
    fixture.write("tenet.toml", config);
    fixture.write("tools/lock.py", "x = 1\n");
    fixture.write("src/app.py", "y = 1\n");
    fixture.write_contract(
        ".contracts/own-tools",
        "\"**\"",
        &[("A tool copy is locked.", "Observed.")],
    );

    for name in packs {
        fixture.write(
            &format!(".contracts/{name}/CONTRACT.md"),
            &format!(
                "---\nname: {name}\ndescription: What must stay true of Python files.\ngoverns: \
                 \"**\"\npack: demo@1\n---\n\n# Python\n\n## A module is short.\n\nPack.\n"
            ),
        );
    }

    fixture.initialize_git();
    fixture.run_git(&["checkout", "-q", "-b", "feature"]);
    fixture
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
///
/// A change to a pack-exempt file selects the project contract that governs it and not the pack
/// contract, and a change to any other file selects both.
#[tokio::test]
async fn a_change_to_a_pack_exempt_file_selects_only_the_project_contract() {
    let fixture = write_project(
        "[pack]\nuse = \"demo@1\"\n\n[[pack.exempt]]\npath = \"tools/**\"\nreason = \"Locked \
         copies.\"\n",
        &["python-style"],
    );
    fixture.write("tools/lock.py", "x = 2\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["own-tools"],
        "a pack-exempt file"
    );
    fixture.write("src/app.py", "y = 2\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["own-tools", "python-style"],
        "an ordinary file"
    );
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
///
/// A change to a file that an entry takes out of one pack contract selects the other pack
/// contract and the project contract, and not the one the entry names.
#[tokio::test]
async fn a_change_to_a_file_exempt_from_one_pack_contract_selects_the_others() {
    let fixture = write_project(
        "[pack]\nuse = \"demo@1\"\n\n[[pack.exempt]]\ncontract = \"python-style\"\npath = \
         \"tools/lock.py\"\nreason = \"Locked copy.\"\n",
        &["python-names", "python-style"],
    );
    fixture.write("tools/lock.py", "x = 2\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["own-tools", "python-names"]
    );
}
