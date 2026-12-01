---
name: python-output-and-telemetry
description: Python programs write output, diagnostics, logs and traces through one channel each, without secrets.
governs:
  - "**/*.py"
---

# Output and telemetry

A program's output is read by people and by other programs, and its telemetry by whoever runs it. These clauses keep
each kind of output in its own channel, in one form, and free of secrets.

## A command-line program writes to standard output and standard error only through one output module, never by calling `print` or using `sys.stdout` directly.

Pack.

One output module decides the format and the stream of every line, so a `--json` flag or a quiet mode is a change in one
place.

## A command-line program writes only its result to standard output and every other line, such as progress and errors, to standard error.

Pack.

A caller that pipes the result into another program gets progress lines mixed into its input. Standard error is for
people.

## An exception message does not end with a period.

Pack.

Messages are joined into longer ones, such as `cannot load config: file missing`, where a period in the middle reads
wrongly.

Check: `node {assets}/checks/exception-period.mjs {scope}`

## An exception message starts with a lowercase word, except a proper noun, an identifier or an interpolated value.

Pack.

A message is usually shown after a prefix, so it continues a sentence rather than starting one.

## An exception message names the failed operation and its input, and quotes each interpolated value with `!r`.

Pack.

`invalid value` alone sends the reader to a debugger. `cannot parse port {text!r}` names both, and `!r` shows an empty
string or stray whitespace.

## Telemetry never carries cookies, headers, credentials, request or response bodies, query strings or personal data, and records an error type, never an exception message.

Pack.

Telemetry is copied to vendors and kept for months. Exception messages often hold the input that failed, which may be
personal data or a secret.

## A request span is named by its registered route or operation template, never by the raw URL.

Pack.

A raw URL holds ids and query strings, so every request makes a new span name and may leak data. The route template
groups them.

## A tracing or export failure never changes an operation's result, never runs the operation again and never blocks the request.

Pack.

Telemetry exists to observe the work. When it fails it must not become the reason the work failed or ran twice.
