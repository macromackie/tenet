//! The request and event types decode every shared fixture, encode it back to the same JSON, and
//! refuse every invalid one with a message that names the problem.

use serde_json::{Map, Number, Value};
use tenet_worker::{DecodeError, Event, Job, Payload, Request};

use crate::fixtures::{read_fixture, read_folder};

/// `value` with every number as a float, because JSON does not tell `0` from `0.0`.
pub(crate) fn normalize_value(value: &Value) -> Value {
    match value {
        Value::Number(number) => {
            number
                .as_f64()
                .and_then(Number::from_f64)
                .map_or_else(|| value.clone(), Value::Number)
        },
        Value::Array(items) => Value::Array(items.iter().map(normalize_value).collect()),
        Value::Object(fields) => {
            Value::Object(
                fields
                    .iter()
                    .map(|(key, field)| (key.clone(), normalize_value(field)))
                    .collect(),
            )
        },
        Value::Null | Value::Bool(_) | Value::String(_) => value.clone(),
    }
}

/// Covers `worker-protocol: the-cli-starts-one-worker-process-for-each-job-and-writes-one`.
///
/// Every request fixture decodes and encodes back to the same JSON, one for each job.
#[test]
fn every_request_fixture_round_trips() {
    let mut jobs = Vec::new();

    for (path, text) in read_folder("requests").unwrap() {
        let request = Request::from_json(&text)
            .map_err(|error| format!("{:?} does not decode: {error:#}", path.display()))
            .unwrap();
        let encoded = serde_json::to_value(&request).unwrap();
        let original: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            normalize_value(&encoded),
            normalize_value(&original),
            "{:?} changed on a round trip",
            path.display()
        );
        let line = request.to_line().unwrap();
        assert!(line.ends_with('\n'), "a request ends its line");
        assert_eq!(line.matches('\n').count(), 1, "a request is one line");
        assert_eq!(Request::from_json(&line).unwrap(), request);
        jobs.push(request.payload.to_job());
    }

    jobs.sort();
    jobs.dedup();
    let every = [
        Job::Ask,
        Job::Check,
        Job::Examine,
        Job::Fix,
        Job::Improve,
        Job::Require,
        Job::Scan,
    ];
    assert_eq!(jobs, every, "one request for each job");
}

/// Covers `worker-protocol: the-worker-answers-with-json-event-lines-on-standard-output-and`.
///
/// Every line of every event fixture decodes and encodes back to the same JSON.
#[test]
fn every_event_fixture_line_round_trips() {
    let mut count = 0_usize;

    for (path, text) in read_folder("events").unwrap() {
        for line in text.lines() {
            let event = Event::from_line(line)
                .map_err(|error| format!("{:?}: {line:?}: {error:#}", path.display()))
                .unwrap();
            let encoded = serde_json::to_value(&event).unwrap();
            let original: Value = serde_json::from_str(line).unwrap();
            assert_eq!(
                normalize_value(&encoded),
                normalize_value(&original),
                "{:?} changed on a round trip",
                path.display()
            );
            count = count.saturating_add(1);
        }

        let last = text.lines().last().map(Event::from_line);
        assert!(
            matches!(last, Some(Ok(Event::Done(_)))),
            "{:?} ends with `done`",
            path.display()
        );
    }

    assert!(count > 20_usize, "the fixtures hold many events");
}

/// Covers `worker-protocol: a-request-carries-protocol-version-1-and-the-worker-refuses-any`.
///
/// A request always carries protocol 1, and any other version is refused with a message.
#[test]
fn a_request_carries_protocol_one_and_refuses_another() {
    let request = Request::from_json(&read_fixture("requests", "check.json").unwrap()).unwrap();
    let encoded = serde_json::to_value(&request).unwrap();
    assert_eq!(encoded.get("protocol"), Some(&Value::from(1_u8)));
    let wrong = read_fixture("invalid", "wrong-protocol.json").unwrap();
    let error = Request::from_json(&wrong).unwrap_err();
    assert!(
        error.problem.contains("protocol version 2"),
        "the error names the version: {error:#}"
    );
}

/// Covers `worker-protocol: an-unknown-field-in-a-request-or-an-event-is-an-error-for-the`.
///
/// Every invalid fixture is refused, and the error names the problem.
#[test]
fn every_invalid_fixture_is_refused_with_its_problem() {
    let expected = [
        ("unknown-event-field.jsonl", true, "unknown field `extra`"),
        ("unknown-event.jsonl", true, "unknown variant `mystery`"),
        ("unknown-field.json", false, "unknown field `extra`"),
        ("wrong-protocol.json", false, "protocol version 2"),
    ];
    let files = read_folder("invalid").unwrap();
    assert_eq!(
        files.len(),
        expected.len(),
        "every invalid fixture is named here"
    );

    for ((path, text), (name, is_events, problem)) in files.iter().zip(expected) {
        assert!(path.ends_with(name), "{:?} is {name:?}", path.display());
        let refused = read_refusal(text, is_events);
        let error = refused
            .ok_or_else(|| format!("{name:?} is accepted"))
            .unwrap();
        assert!(
            error.problem.contains(problem),
            "{name:?} is refused for {problem:?}: {error:#}"
        );
    }
}

/// How `text` is refused: as event lines when `is_events`, else as one request.
fn read_refusal(text: &str, is_events: bool) -> Option<DecodeError> {
    if is_events {
        text.lines().map(Event::from_line).find_map(Result::err)
    } else {
        Request::from_json(text).err()
    }
}

/// The object at `pointer` in `value`.
fn find_object_at<'value>(
    value: &'value mut Value,
    pointer: &str,
) -> Option<&'value mut Map<String, Value>> {
    value.pointer_mut(pointer).and_then(Value::as_object_mut)
}

/// Covers `worker-protocol: an-unknown-field-in-a-request-or-an-event-is-an-error-for-the`.
///
/// An unknown field inside a payload or inside a nested shape of an event is refused too.
#[test]
fn an_unknown_nested_field_is_refused() {
    let mut value: Value =
        serde_json::from_str(&read_fixture("requests", "check.json").unwrap()).unwrap();
    let _absent = find_object_at(&mut value, "/payload")
        .unwrap()
        .insert("extra".to_owned(), Value::Bool(true));
    let error = Request::from_json(&value.to_string()).unwrap_err();
    assert!(
        error.problem.contains("\"check\""),
        "names the job: {error:#}"
    );
    assert!(error.problem.contains("unknown field `extra`"), "{error:?}");
    let event = concat!(
        r#"{"event": "done", "ok": false, "cost_usd": 0, "requests": 0, "#,
        r#""error": {"code": "internal", "message": "x", "extra": 1}}"#
    );
    let refused = Event::from_line(event).unwrap_err();
    assert!(
        refused.problem.contains("unknown field `extra`"),
        "{refused:?}"
    );
}

/// Covers `worker-protocol: the-cli-starts-one-worker-process-for-each-job-and-writes-one`.
///
/// A payload that belongs to another job is refused, so `job` and `payload` always agree.
#[test]
fn a_payload_of_another_job_is_refused() {
    let mut value: Value =
        serde_json::from_str(&read_fixture("requests", "scan.json").unwrap()).unwrap();
    let _scan = find_object_at(&mut value, "")
        .unwrap()
        .insert("job".to_owned(), Value::from("check"));
    let refused = Request::from_json(&value.to_string()).unwrap_err();
    assert!(refused.problem.contains("\"check\""), "{refused:?}");
    let _check = find_object_at(&mut value, "")
        .unwrap()
        .insert("job".to_owned(), Value::from("improve"));
    let request = Request::from_json(&value.to_string()).unwrap();
    assert!(matches!(request.payload, Payload::Improve(_)));
}
