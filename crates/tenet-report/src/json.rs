use serde_json::Value;

use crate::Report;

/// The JSON rendering: the report value itself as one pretty-printed document with sorted keys
/// and a final newline.
#[inline]
pub fn render_json(report: &Report) -> Result<String, serde_json::Error> {
    render_sorted(serde_json::to_value(report)?)
}

/// The JSON Schema of the report, generated from the Rust types, as committed at
/// `schemas/report.schema.json`.
#[inline]
pub fn report_schema() -> Result<String, serde_json::Error> {
    render_sorted(schemars::schema_for!(Report).to_value())
}

fn render_sorted(mut value: Value) -> Result<String, serde_json::Error> {
    value.sort_all_objects();
    let mut text = serde_json::to_string_pretty(&value)?;
    text.push('\n');
    Ok(text)
}
