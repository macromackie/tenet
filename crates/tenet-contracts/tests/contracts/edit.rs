//! Byte-preserving edits of `CONTRACT.md` and the canonical form of a new contract.

use tenet_contracts::{
    ContractChange,
    CreateContract,
    DraftClause,
    DropClause,
    Kind,
    Problem,
    ReplaceClause,
    SetGoverns,
    Source,
    apply_change,
    parse_document,
};

use crate::documents::{DOCUMENTS, read_document};

const PATH: &str = ".contracts/refunds/CONTRACT.md";

fn build_stated_source() -> Source {
    Source::Stated {
        by: Some("@macromackie".to_owned()),
        on: Some("2026-11-30".to_owned()),
    }
}

fn build_draft(sentence: &str, source: Source, prose: Option<&str>) -> DraftClause {
    DraftClause {
        prose: prose.map(str::to_owned),
        sentence: sentence.to_owned(),
        source,
    }
}

fn apply(text: &str, change: &ContractChange) -> Result<String, Problem> {
    apply_change(PATH, Some(text), change)
}

fn replace(id: &str, sentence: &str, source: Source) -> ContractChange {
    ContractChange::ReplaceClause(ReplaceClause {
        id: id.to_owned(),
        sentence: sentence.to_owned(),
        source,
    })
}

fn build_governs_change(globs: &[&str]) -> ContractChange {
    ContractChange::SetGoverns(SetGoverns {
        governs: globs.iter().map(|glob| (*glob).to_owned()).collect(),
    })
}

/// Covers `contract-format: parsing-a-contract-and-writing-it-back-leaves-a-hand-written`.
#[test]
fn rewriting_every_part_of_a_real_document_unchanged_changes_no_byte() {
    for name in DOCUMENTS.into_iter().filter(|name| *name != "commands") {
        let (path, text) = read_document(name).unwrap();
        let document = parse_document(&path, &text).unwrap();
        let same_governs = ContractChange::SetGoverns(SetGoverns {
            governs: document.governs.clone(),
        });
        assert_eq!(
            apply_change(&path, Some(&text), &same_governs).unwrap(),
            text,
            "{name:?}"
        );

        for clause in &document.clauses {
            let change = replace(&clause.id, &clause.sentence, clause.source.clone());
            assert_eq!(
                apply_change(&path, Some(&text), &change).unwrap(),
                text,
                "{name:?}"
            );
        }
    }
}

/// Covers `contract-format: parsing-a-contract-and-writing-it-back-leaves-a-hand-written`.
#[test]
fn a_new_contract_is_rendered_in_the_canonical_form_of_the_spec() {
    let (_, example) = read_document("refunds").unwrap();
    let create = CreateContract {
        clauses: vec![
            build_draft(
                "A refund never exceeds its charge.",
                build_stated_source(),
                None,
            ),
            build_draft(
                "Refunding twice with the same request id changes nothing.",
                Source::Derived {
                    from: "the doc comment on `refund()`".to_owned(),
                },
                None,
            ),
            build_draft(
                "An empty batch returns an empty result.",
                Source::Observed {},
                None,
            ),
        ],
        description: "What must stay true of refunds in the billing package.".to_owned(),
        directory: ".contracts/refunds".to_owned(),
        governs: vec!["src/refunds/**".to_owned()],
        intro: None,
        kind: Some(Kind::Function),
        name: "refunds".to_owned(),
        title: "Refunds".to_owned(),
    };
    let rendered = apply_change(PATH, None, &ContractChange::Create(create.clone())).unwrap();
    assert_eq!(rendered, example);
    drop(apply(&rendered, &ContractChange::Create(create)).unwrap_err());
}

/// Covers `contract-format: parsing-a-contract-and-writing-it-back-leaves-a-hand-written`.
#[test]
fn replacing_a_clause_touches_only_its_heading_and_source_line() {
    let (_, text) = read_document("refunds").unwrap();
    let edited = apply(
        &text,
        &replace(
            "an-empty-batch-returns-an-empty-result",
            "An empty batch throws EmptyInput.",
            build_stated_source(),
        ),
    )
    .unwrap();
    let expected = text
        .replace(
            "## An empty batch returns an empty result.",
            "## An empty batch throws EmptyInput.",
        )
        .replace("\nObserved.\n", "\nStated by @macromackie on 2026-11-30.\n");
    assert_eq!(edited, expected);
    let missing = apply(
        &text,
        &replace("no-such-clause", "A thing holds.", build_stated_source()),
    );
    assert!(missing.unwrap_err().message.contains("no-such-clause"));
}

/// Clause bodies without a source line, and the same bodies once the stated source is written.
const SOURCE_LINE_CASES: [(&str, &str); 4] = [
    (
        "## Money is in cents.\n\nUse integers.\n",
        "## Money is in cents.\n\nStated by @macromackie on 2026-11-30.\n\nUse integers.\n",
    ),
    (
        "## Money is in cents.\nUse integers.\n",
        "## Money is in cents.\n\nStated by @macromackie on 2026-11-30.\n\nUse integers.\n",
    ),
    (
        "## Money is in cents.\n",
        "## Money is in cents.\n\nStated by @macromackie on 2026-11-30.\n",
    ),
    (
        "## Money is in cents.\n\n## B holds.\n",
        "## Money is in cents.\n\nStated by @macromackie on 2026-11-30.\n\n## B holds.\n",
    ),
];

/// Covers `contract-format: a-clause-names-its-source-on-the-first-line-under-its-heading`.
#[test]
fn a_hand_written_clause_gains_a_source_line_and_keeps_its_prose() {
    let head = "---\nname: refunds\ndescription: R.\ngoverns: src/**\n---\n\n# Refunds\n\n";

    for (body, expected) in SOURCE_LINE_CASES {
        let text = format!("{head}{body}");
        let edited = apply(
            &text,
            &replace(
                "money-is-in-cents",
                "Money is in cents.",
                build_stated_source(),
            ),
        )
        .unwrap();
        assert_eq!(edited, format!("{head}{expected}"), "{body:?}");
    }

    let unnamed = Source::Stated { by: None, on: None };
    let text = format!("{head}## Money is in cents.\n\nObserved.\n\nUse integers.\n");
    let edited = apply(
        &text,
        &replace("money-is-in-cents", "Money is in cents.", unnamed),
    )
    .unwrap();
    assert_eq!(
        edited,
        format!("{head}## Money is in cents.\n\nUse integers.\n")
    );
    let half = Source::Stated {
        by: Some("@macromackie".to_owned()),
        on: None,
    };
    let problem = apply(
        &text,
        &replace("money-is-in-cents", "Money is in cents.", half),
    );
    assert!(problem.unwrap_err().message.contains("`by` and `on`"));
}

/// Covers `contract-format: parsing-a-contract-and-writing-it-back-leaves-a-hand-written`.
#[test]
fn adding_and_dropping_clauses_touch_only_their_own_lines() {
    let (_, text) = read_document("refunds").unwrap();
    let add = ContractChange::AddClause(build_draft(
        "A refund is logged.",
        Source::Observed {},
        Some("Every one."),
    ));
    let added = apply(&text, &add).unwrap();
    assert_eq!(
        added,
        format!("{text}\n## A refund is logged.\n\nObserved.\n\nEvery one.\n")
    );
    let dropped_last = apply(
        &added,
        &ContractChange::DropClause(DropClause {
            id: "a-refund-is-logged".to_owned(),
        }),
    )
    .unwrap();
    assert_eq!(dropped_last, text);
    let dropped_middle = apply(
        &text,
        &ContractChange::DropClause(DropClause {
            id: "refunding-twice-with-the-same-request-id-changes-nothing".to_owned(),
        }),
    )
    .unwrap();
    let expected = text.replace(
        "## Refunding twice with the same request id changes nothing.\n\nDerived from the doc \
         comment on `refund()`.\n\n",
        "",
    );
    assert_eq!(dropped_middle, expected);
    let duplicate = ContractChange::AddClause(build_draft(
        "A refund never exceeds its charge!.",
        build_stated_source(),
        None,
    ));
    drop(apply(&text, &duplicate).unwrap_err());
    let crlf = text.replace('\n', "\r\n");
    let added_crlf = apply(&crlf, &add).unwrap();
    assert_eq!(added_crlf, added.replace('\n', "\r\n"));
}

/// Covers `contract-format: contract-md-starts-with-frontmatter-that-has-name-description`.
#[test]
fn setting_governs_keeps_its_form_and_quotes_what_yaml_needs() {
    let (_, text) = read_document("refunds").unwrap();
    let one = apply(&text, &build_governs_change(&["src/refund/**"])).unwrap();
    assert_eq!(
        one,
        text.replace("governs: src/refunds/**\n", "governs: src/refund/**\n")
    );
    let many = apply(
        &text,
        &build_governs_change(&["src/**", "!src/gen/**", "**/*.ts"]),
    )
    .unwrap();
    assert_eq!(
        many,
        text.replace(
            "governs: src/refunds/**\n",
            "governs:\n  - src/**\n  - \"!src/gen/**\"\n  - \"**/*.ts\"\n"
        )
    );
    let back = apply(&many, &build_governs_change(&["src/**"])).unwrap();
    assert_eq!(
        back,
        text.replace("governs: src/refunds/**\n", "governs:\n  - src/**\n")
    );
    let parsed = parse_document(PATH, &many).unwrap();
    assert_eq!(parsed.governs, ["src/**", "!src/gen/**", "**/*.ts"]);
    drop(apply(&text, &build_governs_change(&["/abs/**"])).unwrap_err());
}
