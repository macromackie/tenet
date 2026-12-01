//! `tenet.toml`: reading, defaults, located problems, writing and resolution into settings.

use std::fs;

use tenet_contracts::{
    Config,
    DEFAULT_BUDGET_USD,
    DEFAULT_KEEPER_MODEL,
    Overrides,
    Reshape,
    Settings,
    parse_config,
    read_config,
    render_config,
    resolve_settings,
    write_config,
};

use crate::requests::read_request;

/// The example of the contract-format contract, with the request fixture's exemption reason.
const EXAMPLE: &str = r#"[pack]
use = ["typescript@1"]        # one string or a list

[[pack.exempt]]
path = "tools/vendored/**"
reason = "Locked copies of released tools. A hash check fails when a byte changes."

[[pack.exempt]]
contract = "typescript-naming"  # this one pack contract only
path = "src/wire.ts"
reason = "The wire format fixes these field names."

[models]
keeper = "deepseek/deepseek-v4.1-flash-1017"   # small and fast, one per contract
lead = "anthropic/claude-sonnet-5.5"           # large, one per run
examiner = "openai/gpt-6.2-sol"                # large, never the keeper's model

[budget]
usd = 5.00                    # ceiling for one command; --budget overrides it

[fixed]
suite = "npm test"            # this command must keep passing
surface = ["src/**"]          # names and paths here must not change; "all" means every file
reshape = "off"               # off, adapters or free

[[exempt]]
path = "packages/legacy/**"
reason = "Generated client."
"#;

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn the_spec_example_resolves_to_the_request_fixture_settings() {
    let config = parse_config(EXAMPLE).unwrap();
    assert_eq!(config.pack.clone().unwrap().uses.unwrap(), ["typescript@1"]);
    let settings = resolve_settings(&config, &Overrides::default()).unwrap();
    let fixture = read_request("check").unwrap();
    let expected: Settings =
        serde_json::from_value(fixture.get("settings").unwrap().clone()).unwrap();
    assert_eq!(settings, expected);
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn every_table_is_optional_and_the_defaults_are_the_spec_values() {
    let root = tempfile::tempdir().unwrap();
    let config = read_config(root.path()).unwrap();
    assert_eq!(config, Config::default());
    let settings = resolve_settings(&parse_config("").unwrap(), &Overrides::default()).unwrap();
    let example = resolve_settings(&parse_config(EXAMPLE).unwrap(), &Overrides::default()).unwrap();
    assert_eq!(settings.models, example.models);
    assert!((settings.budget_usd - DEFAULT_BUDGET_USD).abs() < f64::EPSILON);
    let fixed = settings.fixed.unwrap();
    assert_eq!(fixed.reshape, Some(Reshape::Off));
    assert_eq!((fixed.suite, fixed.surface), (None, None));
    assert_eq!(settings.exempt, None);
    assert!(!settings.is_private);
    let one = parse_config("[pack]\nuse = \"typescript@1\"\n").unwrap();
    assert_eq!(one.pack.unwrap().uses.unwrap(), ["typescript@1"]);
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn overrides_come_before_the_file_and_the_file_before_the_defaults() {
    let config = parse_config("[models]\nlead = \"x/lead\"\n[budget]\nusd = 2.5\n").unwrap();
    let file = resolve_settings(&config, &Overrides::default()).unwrap();
    assert_eq!(file.models.lead, "x/lead");
    assert_eq!(file.models.keeper, DEFAULT_KEEPER_MODEL);
    assert!((file.budget_usd - 2.5).abs() < f64::EPSILON);
    let overrides = Overrides {
        budget_usd: Some(1.0_f64),
        examiner: None,
        keeper: Some("y/keeper".to_owned()),
        lead: Some("y/lead".to_owned()),
        is_private: true,
    };
    let over = resolve_settings(&config, &overrides).unwrap();
    assert_eq!(
        (over.models.keeper.as_str(), over.models.lead.as_str()),
        ("y/keeper", "y/lead")
    );
    assert!((over.budget_usd - 1.0_f64).abs() < f64::EPSILON);
    assert!(over.is_private);
    let same = Overrides {
        examiner: Some(DEFAULT_KEEPER_MODEL.to_owned()),
        ..Overrides::default()
    };
    drop(resolve_settings(&config, &same).unwrap_err());
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn an_unknown_key_or_a_bad_value_is_a_problem_with_its_line() {
    let cases = [
        ("[models]\nkeeper = \"a/b\"\nwriter = \"c/d\"\n", 3),
        ("[budget]\nusd = 5.0\n\n[colors]\nred = 1\n", 4),
        ("[budget]\nusd = -1.0\n", 2),
        ("[fixed]\nreshape = \"sometimes\"\n", 2),
        ("[pack]\nuse = [\"typescript\"]\n", 2),
        ("[[exempt]]\npath = \"/abs\"\nreason = \"R.\"\n", 2),
        ("[models\n", 1),
    ];

    for (text, line) in cases {
        let problem = parse_config(text).unwrap_err();
        assert_eq!(problem.line, Some(line), "{text:?}: {problem:#}");
        assert_eq!(problem.path, "tenet.toml");
    }
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn a_written_config_reads_back_equal() {
    let root = tempfile::tempdir().unwrap();
    let config = parse_config(EXAMPLE).unwrap();
    write_config(root.path(), &config).unwrap();
    let text = fs::read_to_string(root.path().join("tenet.toml")).unwrap();
    assert_eq!(text, render_config(&config));
    assert!(text.contains("use = [\"typescript@1\"]"));
    assert_eq!(read_config(root.path()).unwrap(), config);
}

/// The `tenet.toml` of the `contract-format` example that exempts a path from pack contracts.
const PACK_EXEMPT: &str = r#"[pack]
use = ["python@1"]

[[pack.exempt]]
path = "workspaces/core/.checks/**"
reason = "Locked copies of released tools. A hash check fails when a byte changes."
"#;

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`:
/// `[[pack.exempt]]` comes with or without `use`, and `use = []` with entries is allowed.
#[test]
fn pack_exempt_entries_parse_with_or_without_use() {
    let config = parse_config(PACK_EXEMPT).unwrap();
    let pack = config.pack.unwrap();
    assert_eq!(pack.uses, Some(vec!["python@1".to_owned()]));
    let paths: Vec<&str> = pack
        .exempt
        .iter()
        .map(|entry| entry.path.as_str())
        .collect();
    assert_eq!(paths, ["workspaces/core/.checks/**"]);
    let without_use = PACK_EXEMPT.replace("[pack]\nuse = [\"python@1\"]\n\n", "");
    let unchosen = parse_config(&without_use).unwrap().pack.unwrap();
    assert_eq!((unchosen.uses, unchosen.exempt.len()), (None, 1));
    let none = parse_config(&PACK_EXEMPT.replace("[\"python@1\"]", "[]")).unwrap();
    assert_eq!(none.pack.unwrap().uses, Some(Vec::new()));
    let settings = resolve_settings(&parse_config(PACK_EXEMPT).unwrap(), &Overrides::default());
    assert_eq!(
        settings.unwrap().exempt,
        None,
        "a pack exemption is no exempt piece"
    );
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`: an
/// unknown key, a missing `reason` or a bad glob in either exemption is a problem with its line.
#[test]
fn a_bad_exemption_is_a_problem_with_its_line() {
    let good = "[[pack.exempt]]\npath = \"a/**\"\nreason = \"R.\"\n\n";
    let cases = [
        (
            format!("{good}[[pack.exempt]]\npath = \"b/**\"\nreason = \"R.\"\nwhy = 1\n"),
            8,
        ),
        (
            format!("[budget]\nusd = 1.0\n\n{good}[[pack.exempt]]\npath = \"b/**\"\n"),
            8,
        ),
        (
            "[budget]\nusd = 1.0\n\n[[exempt]]\npath = \"b/**\"\n".to_owned(),
            4,
        ),
        (
            format!("{good}[[pack.exempt]]\npath = \"b/[\"\nreason = \"R.\"\n"),
            6,
        ),
        (
            format!("{good}[[exempt]]\npath = \"../b\"\nreason = \"R.\"\n"),
            6,
        ),
        (
            format!(
                "{good}[[pack.exempt]]\npath = \"b/**\"\nreason = \"R.\"\ncontract = \
                 \"Bad_Name\"\n"
            ),
            8,
        ),
        (
            format!(
                "{good}[[exempt]]\ncontract = \"rust-style\"\npath = \"b/**\"\nreason = \"R.\"\n"
            ),
            6,
        ),
    ];

    for (text, line) in cases {
        let problem = parse_config(&text).unwrap_err();
        assert_eq!(problem.line, Some(line), "{text:?}: {problem:#}");
        assert_eq!(problem.path, "tenet.toml");
    }
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
#[test]
fn a_parsed_pack_exempt_file_renders_back_to_itself() {
    assert_eq!(
        render_config(&parse_config(PACK_EXEMPT).unwrap()),
        PACK_EXEMPT
    );
}

/// A `tenet.toml` whose second entry takes one file out of one pack contract.
const ONE_CONTRACT: &str = r#"[pack]
use = ["typescript@1"]

[[pack.exempt]]
path = "tools/**"
reason = "Locked copies."

[[pack.exempt]]
contract = "typescript-naming"
path = "src/wire.ts"
reason = "The wire format fixes these names."
"#;

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`: an
/// entry may name one pack contract in `contract`, and it renders back to itself.
#[test]
fn a_pack_exempt_entry_with_a_contract_parses_and_renders_back_to_itself() {
    let config = parse_config(ONE_CONTRACT).unwrap();
    let named: Vec<Option<&str>> = config
        .pack
        .as_ref()
        .unwrap()
        .exempt
        .iter()
        .map(|entry| entry.contract.as_deref())
        .collect();
    assert_eq!(named, [None, Some("typescript-naming")]);
    assert_eq!(render_config(&config), ONE_CONTRACT);
}
