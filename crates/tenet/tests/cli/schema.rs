//! The committed report schema, and a check of a document against the keywords it uses.

use core::error::Error;
use std::{fs, path::PathBuf};

use serde_json::{Map, Value};

use crate::{find_single_document, project::Fixture};

/// The committed JSON Schema of the report.
fn read_committed_schema() -> Result<Value, Box<dyn Error>> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../schemas/report.schema.json");
    Ok(serde_json::from_str(&fs::read_to_string(path)?)?)
}

/// Where `document` breaks the committed report schema. Empty when it conforms.
pub(crate) fn find_breaks(document: &Value) -> Result<Vec<String>, Box<dyn Error>> {
    let schema = read_committed_schema()?;
    let mut checker = Checker {
        found: Vec::new(),
        schema: &schema,
    };
    checker.visit(&schema, document, "#");
    Ok(checker.found)
}

/// A walk of one document against the schema, gathering what does not fit.
struct Checker<'schema> {
    found: Vec<String>,
    schema: &'schema Value,
}

impl Checker<'_> {
    /// Check `value` at `at` against the `anyOf` and `oneOf` choices of `keywords`.
    fn check_choices(&mut self, keywords: &Map<String, Value>, value: &Value, at: &str) {
        for (word, exactly_one) in [("anyOf", false), ("oneOf", true)] {
            let Some(choices) = keywords.get(word).and_then(Value::as_array) else {
                continue;
            };
            let count = choices
                .iter()
                .filter(|one| self.is_matching(one, value))
                .count();

            if count == 0 || (exactly_one && count != 1) {
                self.found
                    .push(format!("{at} fits {count} of its {word} choices"));
            }
        }
    }

    /// The members of an object value against the object keywords of `keywords`.
    fn check_members(
        &mut self,
        keywords: &Map<String, Value>,
        object: &Map<String, Value>,
        at: &str,
    ) {
        let known = keywords.get("properties").and_then(Value::as_object);
        let names = keywords.get("required").and_then(Value::as_array);

        for name in names.into_iter().flatten().filter_map(Value::as_str) {
            if !object.contains_key(name) {
                self.found.push(format!("{at}/{name} is missing"));
            }
        }

        let closed = keywords.get("additionalProperties") == Some(&Value::Bool(false));

        for (name, member) in object {
            let place = format!("{at}/{name}");

            match known.and_then(|all| all.get(name)) {
                Some(rule) => self.visit(rule, member, &place),
                None if closed => self.found.push(format!("{place} is not in the schema")),
                None => {},
            }
        }
    }

    /// Check `value` at `at` against the `const`, `enum`, `minimum` and `type` of `keywords`.
    fn check_value(&mut self, keywords: &Map<String, Value>, value: &Value, at: &str) {
        if keywords.get("const").is_some_and(|fixed| fixed != value) {
            self.found.push(format!("{at} is not the constant"));
        }

        let listed = keywords.get("enum").and_then(Value::as_array);

        if listed.is_some_and(|all| !all.contains(value)) {
            self.found.push(format!("{at}: {value} is not allowed"));
        }

        let floor = keywords.get("minimum").and_then(Value::as_f64);

        if floor
            .zip(value.as_f64())
            .is_some_and(|(low, got)| got < low)
        {
            self.found
                .push(format!("{at}: {value} is below the minimum"));
        }

        if let Some(wanted) = keywords.get("type")
            && !is_allowed(wanted, value)
        {
            self.found.push(format!("{at}: {value} has the wrong type"));
        }
    }

    /// Whether `value` fits `rule`, without keeping what does not.
    fn is_matching(&self, rule: &Value, value: &Value) -> bool {
        let mut trial = Checker {
            found: Vec::new(),
            schema: self.schema,
        };
        trial.visit(rule, value, "");
        trial.found.is_empty()
    }

    /// Check `value` at `at` against `rule`.
    fn visit(&mut self, rule: &Value, value: &Value, at: &str) {
        let Some(keywords) = rule.as_object() else {
            return;
        };

        if let Some(target) = keywords.get("$ref").and_then(Value::as_str) {
            let pointer = target.trim_start_matches('#');
            let resolved = self.schema.pointer(pointer).unwrap_or(&Value::Null);
            self.visit(resolved, value, at);

            return;
        }

        self.check_choices(keywords, value, at);
        self.check_value(keywords, value, at);

        if let Some(object) = value.as_object() {
            self.check_members(keywords, object, at);
        }

        if let (Some(each), Some(array)) = (keywords.get("items"), value.as_array()) {
            for (index, item) in array.iter().enumerate() {
                self.visit(each, item, &format!("{at}/{index}"));
            }
        }
    }
}

/// Whether the `type` keyword `wanted`, one name or a list, allows a type that `value` answers to.
fn is_allowed(wanted: &Value, value: &Value) -> bool {
    list_type_names(value).iter().any(|name| {
        wanted.as_str() == Some(name)
            || wanted
                .as_array()
                .is_some_and(|all| all.iter().any(|one| one.as_str() == Some(name)))
    })
}

/// The JSON Schema type names `value` answers to.
fn list_type_names(value: &Value) -> &'static [&'static str] {
    if value.is_null() {
        &["null"]
    } else if value.is_boolean() {
        &["boolean"]
    } else if value.is_u64() || value.is_i64() {
        &["integer", "number"]
    } else if value.is_number() {
        &["number"]
    } else if value.is_string() {
        &["string"]
    } else if value.is_array() {
        &["array"]
    } else {
        &["object"]
    }
}

#[test]
fn a_wrong_shape_breaks_the_schema() {
    let fixture = Fixture::create_empty().unwrap();
    let output = fixture.run(&["--json"]).unwrap();
    let mut document = find_single_document(&output).unwrap().unwrap();
    assert_eq!(find_breaks(&document).unwrap(), Vec::<String>::new());
    let summary = document
        .get_mut("summary")
        .and_then(Value::as_object_mut)
        .unwrap();
    drop(summary.insert("extra".to_owned(), Value::from(1_u8)));
    drop(summary.insert("holds".to_owned(), Value::from("none")));
    assert_eq!(find_breaks(&document).unwrap().len(), 2);
}
