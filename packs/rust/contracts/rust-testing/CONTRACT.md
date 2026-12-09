---
name: rust-testing
description: Rust tests keep their assertions meaningful, deterministic and named for their guarantee.
governs:
  - "**/*.rs"
---

# Testing

A test says one thing that must stay true, and it says it the same way on every run. Climb the verification ladder in
order: prefer types and static checks first, property-based tests on pure functions next, deterministic simulation on
state machines, and thin tests against fake boundaries. Avoid bloated, brittle example suites and slow boot-the-app
end-to-end or Playwright harnesses. When reshaping code, use temporary refactoring locks
(`lock -> refactor -> verify -> remove`) and delete them once the migration is verified. Its assertions are plain and
its name states what it protects.

## An ignored test names the reason for the ignore.

Pack.

An ignored test is skipped silently. The reason tells the next reader when it can run again.

Check: `node {assets}/checks/ignore-reason.mjs {scope}`

## A test function body contains no `if`, `match`, `&&` or `||`.

Pack.

A branch in a test means part of it may never run. Write one test per path instead.

Check: `node {assets}/checks/no-test-branches.mjs {scope}`

## Production code never detects that it runs under test with `cfg!(test)`.

Pack.

Code that behaves differently under test is not the code that ships, so the test proves nothing about it.

Check: `node {assets}/checks/no-cfg-test.mjs {scope}`

## A test never synchronizes with a sleep such as `thread::sleep` or `tokio::time::sleep`.

Pack.

A sleep is either too short, so the test is flaky, or too long, so the test is slow. Wait on the event itself.

Check: `node {assets}/checks/no-sleep.mjs {scope}`

## A test derives the expected value of a computed result from the specification and the original inputs, without the operation under test or its helpers.

Pack.

An expected value computed by the code under test agrees with any bug in it.

## A test function name never contains a sequence marker such as `step_2` or a leading number.

Pack.

Step numbers go stale when a step is added, and they suggest that tests depend on their order.

Check: `node {assets}/checks/test-names.mjs {scope}`

## A test helper or fixture used by two test files is declared once in the package's test support folder and imported, never copied.

Pack.

Copied helpers drift apart, and a fix lands in only one copy.

## Tests that need network access, credentials or paid services are kept out of the default `cargo test` run.

Pack.

A default run that needs the network or a paid account fails on a laptop and in CI for reasons unrelated to the change.
Gate those tests with `#[ignore]` or a feature.
