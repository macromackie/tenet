//! The published reference, generated from the command model, and the test that keeps the
//! committed files equal to it.

use core::iter;
use std::{fs, path::Path};

use clap::Arg;
use serde_json::{Value, json};

use crate::{
    model::{EXIT_CODES, Example, FLAGS, Flag, FlagKind, GUIDE, HOME, Spec, VERBS},
    parser,
    settings,
};

/// The committed JSON reference.
const JSON_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../docs/reference/cli.json");

/// The committed Markdown reference.
const MARKDOWN_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../docs/reference/cli.md");

/// The fewest dashes a Markdown table's delimiter row writes for a column.
const MIN_COLUMN_WIDTH: usize = 3;

/// How a flag is written, such as `--budget <dollars>`.
fn render_flag_usage(flag: &Flag) -> String {
    match flag.kind {
        FlagKind::Dollars => format!("--{} <dollars>", flag.name),
        FlagKind::Help | FlagKind::Switch | FlagKind::Version => format!("--{}", flag.name),
    }
}

fn render_command_json(spec: &Spec) -> Value {
    let arguments: Vec<Value> = spec
        .arguments
        .iter()
        .map(|argument| {
            json!({
                "help": argument.help,
                "many": argument.allows_many,
                "name": argument.name,
                "required": argument.is_required,
            })
        })
        .collect();
    let examples: Vec<Value> = spec
        .examples
        .iter()
        .map(|example: &Example| json!({ "command": example.command, "why": example.why }))
        .collect();
    json!({
        "arguments": arguments,
        "examples": examples,
        "name": spec.name,
        "summary": spec.summary,
        "usage": spec.render_usage(),
        "who_works": spec.who,
    })
}

/// The JSON reference: every command, flag and exit code.
pub(crate) fn render_json() -> String {
    let kind = |flag: &Flag| {
        match flag.kind {
            FlagKind::Dollars => "dollars",
            FlagKind::Help => "help",
            FlagKind::Switch => "switch",
            FlagKind::Version => "version",
        }
    };
    let flags: Vec<Value> = FLAGS
        .iter()
        .map(|flag| {
            json!({
                "help": flag.help,
                "kind": kind(flag),
                "name": flag.name,
                "usage": render_flag_usage(flag),
            })
        })
        .collect();
    let commands: Vec<Value> = iter::once(&HOME)
        .chain(VERBS.iter())
        .map(render_command_json)
        .collect();
    let exit_codes: Vec<Value> = EXIT_CODES
        .iter()
        .map(|exit| json!({ "code": exit.code, "meaning": exit.meaning }))
        .collect();
    let mut value = json!({
        "commands": commands,
        "exit_codes": exit_codes,
        "flags": flags,
        "guide": GUIDE,
        "schema": "tenet.cli/1",
    });
    value.sort_all_objects();
    let mut text = serde_json::to_string_pretty(&value).unwrap();
    text.push('\n');
    text
}

/// The Markdown reference.
pub(crate) fn render_markdown() -> String {
    let mut lines = vec![
        "# Tenet command line".to_owned(),
        String::new(),
        "<!-- Generated from crates/tenet/src/model.rs. Rewrite it with TENET_BLESS=1 cargo test \
         -p tenet. -->"
            .to_owned(),
        String::new(),
        GUIDE.to_owned(),
        String::new(),
    ];
    let commands: Vec<Vec<String>> = iter::once(&HOME)
        .chain(VERBS.iter())
        .map(|spec| {
            vec![
                format!("`{}`", spec.render_usage()),
                spec.summary.to_owned(),
                spec.who.to_owned(),
            ]
        })
        .collect();
    lines.extend(render_table(
        &["Command", "What it does", "Who works"],
        &commands,
    ));
    lines.extend(["", "## Flags", "", "Every command accepts every flag.", ""].map(str::to_owned));
    let flags: Vec<Vec<String>> = FLAGS
        .iter()
        .map(|flag| {
            vec![
                format!("`{}`", render_flag_usage(flag)),
                flag.help.to_owned(),
            ]
        })
        .collect();
    lines.extend(render_table(&["Flag", "What it does"], &flags));
    lines.extend(["", "## Exit codes", ""].map(str::to_owned));
    let exits: Vec<Vec<String>> = EXIT_CODES
        .iter()
        .map(|exit| vec![exit.code.to_string(), exit.meaning.to_owned()])
        .collect();
    lines.extend(render_table(&["Code", "Meaning"], &exits));

    for spec in iter::once(&HOME).chain(VERBS.iter()) {
        lines.extend(render_command_markdown(spec));
    }

    let mut text = lines.join("\n");
    text.push('\n');
    text
}

fn render_command_markdown(spec: &Spec) -> Vec<String> {
    let mut lines = vec![
        String::new(),
        format!("## `{}`", spec.render_title()),
        String::new(),
        spec.summary.to_owned(),
        String::new(),
        "```text".to_owned(),
        spec.render_usage(),
        "```".to_owned(),
        String::new(),
        format!("Who works: {}.", spec.who),
    ];

    if !spec.arguments.is_empty() {
        let arguments: Vec<Vec<String>> = spec
            .arguments
            .iter()
            .map(|argument| {
                vec![
                    format!("`{}`", argument.render_usage()),
                    argument.help.to_owned(),
                ]
            })
            .collect();
        lines.push(String::new());
        lines.extend(render_table(&["Argument", "What it is"], &arguments));
    }

    lines.extend(["", "```sh"].map(str::to_owned));

    for example in spec.examples {
        lines.push(format!("# {}", example.why));
        lines.push(example.command.to_owned());
    }

    lines.push("```".to_owned());
    lines
}

/// A Markdown table with each column padded to its widest cell, as `oxfmt` aligns a table.
fn render_table(header: &[&str], rows: &[Vec<String>]) -> Vec<String> {
    let widths: Vec<usize> = header
        .iter()
        .enumerate()
        .map(|(column, title)| {
            rows.iter()
                .filter_map(|row| row.get(column))
                .map(|cell| cell.chars().count())
                .chain([title.chars().count(), MIN_COLUMN_WIDTH])
                .max()
                .unwrap_or(MIN_COLUMN_WIDTH)
        })
        .collect();
    let join = |cells: Vec<String>| format!("| {} |", cells.join(" | "));
    let pad = |cells: &[String]| {
        cells
            .iter()
            .zip(&widths)
            .map(|(cell, width)| format!("{cell:<width$}"))
            .collect()
    };
    let titles: Vec<String> = header.iter().map(|title| (*title).to_owned()).collect();
    let mut lines = vec![
        join(pad(&titles)),
        join(widths.iter().map(|width| "-".repeat(*width)).collect()),
    ];
    lines.extend(rows.iter().map(|row| join(pad(row))));
    lines
}

/// Compare `rendered` with the committed file at `path`, or rewrite it with `TENET_BLESS=1`.
fn assert_committed(path: &str, rendered: &str) {
    if settings::is_blessing() {
        fs::create_dir_all(Path::new(path).parent().unwrap()).unwrap();
        fs::write(path, rendered).unwrap();

        return;
    }

    let committed = fs::read_to_string(path).unwrap_or_default();
    assert!(
        committed == rendered,
        "{path:?} differs from the command model. Run TENET_BLESS=1 cargo test -p tenet to \
         rewrite it."
    );
}

/// Covers `commands: commands-are-declared-once-in-a-command-model-and-the-parser-the`.
#[test]
fn json_reference_matches_the_model() {
    assert_committed(JSON_PATH, &render_json());
}

/// Covers `commands: commands-are-declared-once-in-a-command-model-and-the-parser-the`.
#[test]
fn markdown_reference_matches_the_model() {
    assert_committed(MARKDOWN_PATH, &render_markdown());
}

/// The `name` of each object in the list at `key` of the JSON reference.
fn list_names(reference: &Value, key: &str) -> Vec<String> {
    reference
        .get(key)
        .and_then(Value::as_array)
        .unwrap()
        .iter()
        .map(|item| item.get("name").and_then(Value::as_str).unwrap().to_owned())
        .collect()
}

/// Covers `commands: commands-are-declared-once-in-a-command-model-and-the-parser-the`.
#[test]
fn reference_lists_every_command_and_flag_of_the_parser() {
    let parser = parser::build_command();
    let reference: Value = serde_json::from_str(&render_json()).unwrap();
    let mut commands = vec!["tenet".to_owned()];
    commands.extend(
        parser
            .get_subcommands()
            .map(|sub| sub.get_name().to_owned()),
    );
    assert_eq!(list_names(&reference, "commands"), commands);
    let flags: Vec<String> = parser
        .get_arguments()
        .filter_map(Arg::get_long)
        .map(str::to_owned)
        .collect();
    assert_eq!(list_names(&reference, "flags"), flags);
}
