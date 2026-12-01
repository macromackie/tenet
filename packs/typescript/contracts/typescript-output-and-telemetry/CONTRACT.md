---
name: typescript-output-and-telemetry
description: TypeScript programs write output, diagnostics, logs and traces through one channel each, without secrets.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Output and telemetry

Output, logs and traces are interfaces too. These clauses give each one a single channel and a fixed form, and keep
secrets and user data out of all of them.

## A command-line program writes to standard output and standard error only through one output module, never by calling `console` or `process.stdout` directly.

Pack.

One output module is one place to change format, colour or quiet mode, and the only place a test needs to capture.

## A command-line program writes only its result to standard output and every other line, such as progress and errors, to standard error.

Pack.

A result on standard output can be piped into another program. A progress line mixed into it breaks the pipe.

## Only the program's entry point ends the process, and it does so with an exit status from one declared closed set.

Pack.

`process.exit` deep in the code skips cleanup and makes the code impossible to call from a test. One entry point with
one set of exit codes gives callers a contract.

## An error message does not end with a period.

Pack.

Messages are joined into longer messages and logs, where a period in the middle reads wrong.

Check: `node {assets}/checks/error-message-periods.mjs {scope}`

## An error message starts with a lowercase word, except a proper noun, an identifier or an interpolated value.

Pack.

A message that is joined after a prefix, such as `read config: file missing`, reads as one sentence only when it starts
in lower case.

## Telemetry never carries cookies, headers, credentials, request or response bodies, query strings or personal data, and records an error type, never an exception message.

Pack.

Telemetry is copied to vendors and kept for months. It carries what happened, never secrets or user content, and an
error's type is safe where its message may not be.

## A request span is named by its registered route or operation template, never by the raw URL.

Pack.

A raw URL holds ids, so every request makes a new span name and the dashboards cannot group them.
