//! Parsing `CONTRACT.md`: frontmatter, title, clauses, sources and located problems.

use tenet_contracts::{Clause, Document, Kind, Problem, Source, parse_document};

use crate::{
    documents::{DOCUMENTS, read_document},
    requests::read_request,
};

const PATH: &str = "packages/billing/.contracts/refunds/CONTRACT.md";

const HEAD: &str = "---\nname: refunds\ndescription: Refunds.\ngoverns: src/**\n---\n\n# Refunds\n";

fn parse(text: &str) -> Result<Document, Problem> {
    parse_document(PATH, text)
}

/// The problem with `text`, or a problem with no line when it parses.
fn refuse(text: &str) -> Problem {
    parse(text)
        .err()
        .unwrap_or_else(|| Problem::new(PATH, "the document parsed".to_owned()))
}

fn with_body(body: &str) -> String {
    format!("{HEAD}{body}")
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
///
/// Covers `contract-format: a-clause-names-its-source-on-the-first-line-under-its-heading`.
#[test]
fn the_request_fixture_document_parses_to_its_clauses() {
    let request = read_request("check").unwrap();
    let contract = request.pointer("/contracts/0").unwrap().clone();
    let document = parse(contract.get("document").unwrap().as_str().unwrap()).unwrap();
    let expected: Vec<Clause> =
        serde_json::from_value(contract.get("clauses").unwrap().clone()).unwrap();
    assert_eq!(document.clauses, expected);
    assert_eq!(document.title, "Refunds");
    assert_eq!(document.name, "refunds");
    assert_eq!(document.kind, Some(Kind::Function));
    assert_eq!(document.governs, ["src/refunds/**"]);
    assert_eq!(document.pack, None);
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
#[test]
fn every_real_document_parses_with_one_clause_per_heading_outside_code() {
    for name in DOCUMENTS.into_iter().filter(|name| *name != "commands") {
        let (path, text) = read_document(name).unwrap();
        let document = parse_document(&path, &text).unwrap();
        assert_eq!(document.name, name);
        assert!(!document.clauses.is_empty(), "{name:?}");

        for clause in &document.clauses {
            let line = text.lines().nth(clause.line - 1).unwrap();
            assert_eq!(line, format!("## {}", clause.sentence), "{name:?}");
        }
    }

    let (path, text) = read_document("contract-format").unwrap();
    let spec = parse_document(&path, &text).unwrap();
    assert_eq!(
        spec.clauses.len(),
        13,
        "the example contract's headings are in a code block"
    );
    assert!(spec.intro.starts_with("A contract is a named folder"));
    assert!(
        spec.clauses
            .get(2)
            .is_some_and(|clause| clause.prose.contains("protocol/fixtures/slug-vectors.json"))
    );
}

/// Covers `contract-format: a-malformed-contract-is-reported-with-its-path-and-line-and-no`.
#[test]
fn invalid_yaml_in_a_real_document_is_located_without_its_location_in_the_message() {
    // The `commands` contract's description holds `: ` unquoted, which YAML refuses.
    let (path, text) = read_document("commands").unwrap();
    let problem = parse_document(&path, &text).unwrap_err();
    assert_eq!(problem.path, path);
    assert_eq!(problem.line, Some(3));
    assert!(problem.column.is_some());
    assert!(
        !problem.message.contains("at line"),
        "{:?}",
        problem.message
    );
    assert!(problem.help.is_some());
}

/// Covers `contract-format: a-clause-names-its-source-on-the-first-line-under-its-heading`.
#[test]
fn each_source_line_form_names_its_source() {
    let (path, text) = read_document("refunds").unwrap();
    let document = parse_document(&path, &text).unwrap();
    let sources: Vec<Source> = document
        .clauses
        .into_iter()
        .map(|clause| clause.source)
        .collect();
    assert_eq!(
        sources,
        [
            Source::Stated {
                by: Some("@macromackie".to_owned()),
                on: Some("2026-11-30".to_owned())
            },
            Source::Derived {
                from: "the doc comment on `refund()`".to_owned()
            },
            Source::Observed {},
        ]
    );
    let pack = parse(&with_body("\n## A pack rule holds.\n\nPack.\n")).unwrap();
    assert_eq!(pack.clauses.first().unwrap().source, Source::Pack {});
    let multi = parse(&with_body(
        "\n## Two words.\n\nStated by Ada Lovelace on 1843-07-01.\n",
    ));
    assert_eq!(
        multi.unwrap().clauses.first().unwrap().source,
        Source::Stated {
            by: Some("Ada Lovelace".to_owned()),
            on: Some("1843-07-01".to_owned())
        }
    );
}

/// Covers `contract-format: a-clause-names-its-source-on-the-first-line-under-its-heading`.
#[test]
fn a_clause_with_no_source_line_is_stated_with_no_author_and_its_text_is_prose() {
    let document = parse(&with_body(
        "\n## Money is in cents.\n\nUse integers.\n\n### Why\n\nFloats round.\n",
    ))
    .unwrap();
    let clause = document.clauses.first().unwrap();
    assert_eq!(clause.source, Source::Stated { by: None, on: None });
    assert_eq!(clause.prose, "Use integers.\n\n### Why\n\nFloats round.");
    assert_eq!(clause.id, "money-is-in-cents");
    assert_eq!(clause.line, 9);
    let bad_date = parse(&with_body(
        "\n## Money is in cents.\n\nStated by @macromackie on today.\n",
    ))
    .unwrap();
    assert_eq!(
        bad_date.clauses.first().unwrap().source,
        Source::Stated { by: None, on: None }
    );
    assert_eq!(
        bad_date.clauses.first().unwrap().prose,
        "Stated by @macromackie on today."
    );
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
#[test]
fn the_title_intro_prose_and_an_empty_contract_are_read() {
    let empty = parse(&with_body("\nWhat refunds keep.\n")).unwrap();
    assert!(empty.clauses.is_empty());
    assert_eq!(empty.intro, "What refunds keep.");
    let fenced = parse(&with_body(
        "\n## Real.\n\nObserved.\n\n```md\n## Not a clause.\n# Not a title\n```\n\n~~~\n## Nor \
         this.\n~~~\n",
    ))
    .unwrap();
    assert_eq!(fenced.clauses.len(), 1);
    assert!(
        fenced
            .clauses
            .first()
            .unwrap()
            .prose
            .contains("## Not a clause.")
    );
    let crlf =
        parse(&with_body("\n## A refund holds.\n\nObserved.\n").replace('\n', "\r\n")).unwrap();
    assert_eq!(crlf.clauses.first().unwrap().sentence, "A refund holds.");
    assert_eq!(crlf.clauses.first().unwrap().source, Source::Observed {});
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
#[test]
fn a_bad_clause_sentence_or_a_duplicate_id_is_a_located_problem() {
    let duplicate = refuse(&with_body("\n## A refund holds.\n\n## A refund, holds.\n"));
    assert_eq!(duplicate.line, Some(11));
    assert!(duplicate.message.contains("a-refund-holds"));
    let no_stop = refuse(&with_body("\n## A refund holds\n"));
    assert_eq!(no_stop.line, Some(9));
    let long = refuse(&with_body(&format!("\n## {}.\n", "a".repeat(200))));
    assert!(long.message.contains("200"));
    assert_eq!(refuse(&with_body("\n## ...\n")).line, Some(9));
}

/// Covers `contract-format: every-second-level-heading-in-contract-md-is-one-clause-and-its`.
#[test]
fn the_body_has_exactly_one_title() {
    let none =
        "---\nname: refunds\ndescription: Refunds.\ngoverns: src/**\n---\n\n## A refund holds.\n";
    assert_eq!(refuse(none).line, Some(7));
    let two = with_body("\n## A refund holds.\n\n# Second\n");
    assert_eq!(refuse(&two).line, Some(11));
    let before =
        "---\nname: refunds\ndescription: Refunds.\ngoverns: src/**\n---\nStray.\n# Refunds\n";
    assert_eq!(refuse(before).line, Some(6));
}

/// Frontmatter that is refused, and the line its problem names.
const REFUSED_FRONTMATTER: [(&str, usize); 12] = [
    (
        "---\nname: refunds\ndescription: R.\ngoverns: src/**\nowner: me\n---\n# R\n",
        5,
    ),
    (
        "---\nname: other\ndescription: R.\ngoverns: src/**\n---\n# R\n",
        2,
    ),
    (
        "---\nname: Refunds\ndescription: R.\ngoverns: src/**\n---\n# R\n",
        2,
    ),
    (
        "---\nname: refunds\ndescription: \"\"\ngoverns: src/**\n---\n# R\n",
        3,
    ),
    (
        "---\nname: refunds\ndescription: R.\ngoverns: /src/**\n---\n# R\n",
        4,
    ),
    (
        "---\nname: refunds\ndescription: R.\ngoverns: src/../x\n---\n# R\n",
        4,
    ),
    (
        "---\nname: refunds\ndescription: R.\ngoverns: []\n---\n# R\n",
        4,
    ),
    (
        "---\nname: refunds\ndescription: R.\ngoverns: src/**\npack: typescript\n---\n# R\n",
        5,
    ),
    (
        "---\nname: refunds\ndescription: R.\ngoverns: src/**\nkind: class\n---\n# R\n",
        5,
    ),
    ("---\nname: refunds\ngoverns: src/**\n---\n# R\n", 1),
    ("# R\n", 1),
    ("---\nname: refunds\n", 1),
];

/// Covers `contract-format: contract-md-starts-with-frontmatter-that-has-name-description`.
///
/// Covers `packs: a-synced-contract-carries-pack-name-version-in-its-frontmatter`.
#[test]
fn frontmatter_keys_are_read_and_checked() {
    let list = "---\nname: refunds\ndescription: Refunds.\ngoverns:\n  - src/**\n  - \
                \"!src/gen/**\"\nkind: machine\npack: typescript@1\n---\n\n# Refunds\n";
    let document = parse(list).unwrap();
    assert_eq!(document.governs, ["src/**", "!src/gen/**"]);
    assert_eq!(document.kind, Some(Kind::Machine));
    assert_eq!(document.pack.as_deref(), Some("typescript@1"));

    for (text, line) in REFUSED_FRONTMATTER {
        let problem = refuse(text);
        assert_eq!(problem.line, Some(line), "{text:?}: {problem:#}");
        assert_eq!(problem.path, PATH);
    }

    let long = format!(
        "---\nname: refunds\ndescription: {}\ngoverns: src/**\n---\n# R\n",
        "d".repeat(1025)
    );
    assert_eq!(refuse(&long).line, Some(3));
}

/// Covers `contract-format: contract-md-starts-with-frontmatter-that-has-name-description`.
#[test]
fn a_large_document_or_a_conflict_marker_is_refused() {
    let large = with_body(&format!("\n{}\n", "x".repeat(0x1_0000)));
    assert!(refuse(&large).message.contains("64 KiB"));
    let conflict = with_body("\n<<<<<<< HEAD\n## A.\n=======\n## B.\n>>>>>>> main\n");
    assert_eq!(refuse(&conflict).line, Some(9));
}
