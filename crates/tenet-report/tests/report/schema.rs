//! Covers `report: the-json-rendering-is-the-report-value-itself-with-schema-id`.
//!
//! And its JSON Schema is committed, generated from the Rust types.

use std::path::PathBuf;

use serde_json::{Map, Value};
use tenet_report::{Report, render_json, report_schema};

use crate::{golden, screens};

fn find_schema_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../schemas/report.schema.json")
}

/// Covers the `report` contract.
///
/// The JSON Schema is committed at `schemas/report.schema.json`, generated from the Rust types, and
/// a test fails when the two differ.
#[test]
fn committed_schema_matches_the_types() {
    let generated = report_schema().unwrap();
    golden::check_file(&find_schema_path(), &generated);
}

/// Covers the `report` contract.
///
/// The JSON rendering is the report value itself: every screen's JSON matches the schema, and reads
/// back as the same value.
#[test]
fn every_screen_matches_the_schema_and_reads_back() {
    let schema: Value = serde_json::from_str(&report_schema().unwrap()).unwrap();

    for (name, report, _) in screens::list_screens() {
        let text = render_json(&report).unwrap();
        let value: Value = serde_json::from_str(&text).unwrap();
        let problems = validate(&schema, &schema, &value, "$");
        assert!(problems.is_empty(), "{name:?}: {problems:?}");
        let back: Report = serde_json::from_value(value).unwrap();
        assert_eq!(back, report, "{name:?} does not read back");
    }
}

#[test]
fn the_validator_refuses_a_wrong_shape() {
    let schema: Value = serde_json::from_str(&report_schema().unwrap()).unwrap();
    let mut value: Value =
        serde_json::from_str(&render_json(&screens::check_violated()).unwrap()).unwrap();
    *value.pointer_mut("/contracts/0/clauses/0/state").unwrap() = Value::from("broken");
    let _prior: Option<Value> = value
        .pointer_mut("/summary")
        .unwrap()
        .as_object_mut()
        .unwrap()
        .insert("extra".to_owned(), Value::from(1_u8));
    assert_eq!(validate(&schema, &schema, &value, "$").len(), 2);
}

/// The problems of `value` against `schema`, for the keywords the generated schema uses.
fn validate(root: &Value, schema: &Value, value: &Value, at: &str) -> Vec<String> {
    let Some(rules) = schema.as_object() else {
        return Vec::new();
    };

    if let Some(Value::String(reference)) = rules.get("$ref") {
        let name = reference.trim_start_matches("#/$defs/");
        let target = root
            .pointer(&format!("/$defs/{name}"))
            .unwrap_or(&Value::Null);

        return validate(root, target, value, at);
    }

    let mut problems: Vec<String> = validate_choices(root, rules, value, at)
        .into_iter()
        .chain(validate_value(rules, value, at))
        .collect();

    if let Some(object) = value.as_object() {
        problems.extend(validate_object(root, rules, object, at));
    }

    if let (Some(items), Some(array)) = (rules.get("items"), value.as_array()) {
        for (index, item) in array.iter().enumerate() {
            problems.extend(validate(root, items, item, &format!("{at}[{index}]")));
        }
    }

    problems
}

/// The problem of `value` against the `oneOf` or `anyOf` choices of `rules`, if any.
fn validate_choices(
    root: &Value,
    rules: &Map<String, Value>,
    value: &Value,
    at: &str,
) -> Option<String> {
    let choices = rules
        .get("oneOf")
        .or_else(|| rules.get("anyOf"))
        .and_then(Value::as_array)?;
    let fits = choices
        .iter()
        .filter(|choice| validate(root, choice, value, at).is_empty())
        .count();
    (fits == 0 || (rules.contains_key("oneOf") && fits > 1))
        .then(|| format!("{at}: {fits} choices fit"))
}

/// The problems of `value` against the `enum`, `const` and `type` of `rules`.
fn validate_value(rules: &Map<String, Value>, value: &Value, at: &str) -> Vec<String> {
    let mut problems = Vec::new();

    if let Some(allowed) = rules.get("enum").and_then(Value::as_array)
        && !allowed.contains(value)
    {
        problems.push(format!("{at}: {value} is not one of {allowed:?}"));
    }

    if let Some(constant) = rules.get("const")
        && constant != value
    {
        problems.push(format!("{at}: {value} is not {constant}"));
    }

    if let Some(kind) = rules.get("type")
        && !is_value_of_kind(kind, value)
    {
        problems.push(format!("{at}: {value} is not {kind}"));
    }

    problems
}

fn validate_object(
    root: &Value,
    rules: &Map<String, Value>,
    object: &Map<String, Value>,
    at: &str,
) -> Vec<String> {
    let mut problems = Vec::new();
    let properties = rules.get("properties").and_then(Value::as_object);

    for required in rules
        .get("required")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if !required
            .as_str()
            .is_some_and(|key| object.contains_key(key))
        {
            problems.push(format!("{at}: lacks {required}"));
        }
    }

    for (key, item) in object {
        match properties.and_then(|known| known.get(key)) {
            Some(rule) => problems.extend(validate(root, rule, item, &format!("{at}.{key}"))),
            None if rules.get("additionalProperties") == Some(&Value::Bool(false)) => {
                problems.push(format!("{at}: unknown key {key}"));
            },
            None => {},
        }
    }

    problems
}

fn is_value_of_kind(kind: &Value, value: &Value) -> bool {
    match kind {
        Value::Array(kinds) => kinds.iter().any(|one| is_value_of_kind(one, value)),
        Value::String(name) => is_value_of_named_kind(name, value),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::Object(_) => false,
    }
}

/// Tells whether `value` is of the JSON Schema type `name`.
fn is_value_of_named_kind(name: &str, value: &Value) -> bool {
    match name {
        "array" => value.is_array(),
        "boolean" => value.is_boolean(),
        "integer" => value.is_u64() || value.is_i64(),
        "null" => value.is_null(),
        "number" => value.is_number(),
        "object" => value.is_object(),
        "string" => value.is_string(),
        _ => false,
    }
}
