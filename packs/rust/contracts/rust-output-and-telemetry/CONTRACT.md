---
name: rust-output-and-telemetry
description: Rust programs write output, diagnostics, logs and traces through one channel each, without secrets.
governs:
  - "**/*.rs"
  - "**/Cargo.toml"
---

# Output and telemetry

Each kind of output has one channel: results on standard output, diagnostics on standard error, logs as JSON lines and
traces through `tracing`. None of them carries a secret.

## A command-line program writes to standard output and standard error only through one output module, never by calling `println!` or `eprintln!` directly.

Pack.

One module owns the streams, so output format, color and errors on a closed pipe are handled once.

## A command-line program writes only its result to standard output and every other line, such as progress and errors, to standard error.

Pack.

A script that reads the result must not have to filter progress lines out of it.

## Only the program's entry point ends the process, and it does so with an exit status from one declared closed set.

Pack.

An exit deep in the code skips cleanup and makes the code hard to test. A closed set of statuses lets scripts tell the
failures apart.

## An error message does not end with a period.

Pack.

Error messages are joined into chains such as `reading config: file not found`, and a period breaks the chain.

Check: `node {assets}/checks/error-message-period.mjs {scope}`

## An error message starts with a lowercase word, except a proper noun, an identifier or an interpolated value.

Pack.

A lower-case start reads well in the middle of a chain of messages.

## An error message names the failed operation and its input, and quotes each interpolated value with `{:?}`.

Pack.

`{:?}` shows quotes and escapes, so an empty or odd value is visible. The operation and its input tell the reader where
to look.

## Each log line is one JSON object whose `event` field names a member of a declared closed set.

Pack.

One JSON object per line can be parsed by any tool, and a closed set of events can be counted and alerted on.

## Telemetry never carries cookies, headers, credentials, request or response bodies, query strings or personal data, and records an error type, never an exception message.

Pack.

Telemetry is kept for a long time and read by many people. An exception message can hold user data, and an error type
cannot.

## A request span is named by its registered route or operation template, never by the raw URL.

Pack.

A raw URL holds ids and query strings, so every request gets its own span name and the names cannot be grouped.

## `#[instrument]` is always written with `skip_all`, and each recorded field is named explicitly.

Pack.

Without `skip_all`, `#[instrument]` records every argument, secrets included. Naming each field makes what is recorded a
choice.

Check: `node {assets}/checks/instrument-skip-all.mjs {scope}`

## Spans and events are created only through macros called in the crate's telemetry module.

Pack.

One module that creates spans keeps their names and fields consistent and easy to review.

Check: `node {assets}/checks/telemetry-module-macros.mjs {scope}`

## Code attaches a span to a future with `Instrument::instrument` and never holds an entered span guard across an `await`.

Pack.

An entered guard held across an `await` attaches the span to whatever task runs next on that thread.

## Only application binary crates depend on `tracing-subscriber` or `opentelemetry_sdk`, and library crates record through the `tracing` facade.

Pack.

A library that installs a subscriber takes the choice from the application. Libraries record events, and the binary
decides where they go.

Check: `node {assets}/checks/subscriber-dependencies.mjs {scope}`
