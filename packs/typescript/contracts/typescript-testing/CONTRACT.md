---
name: typescript-testing
description: TypeScript tests keep their assertions meaningful, deterministic and named for their guarantee.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Testing

A test is useful only if it fails when the guarantee breaks, and only then. These clauses keep tests deterministic,
assertions meaningful and production code unaware of tests. Test files are named `*.test.*` or `*.spec.*`.

## A skipped or quarantined test names the reason for the skip.

Pack.

A skip without a reason becomes permanent, because nobody knows when it may be removed.

Check: `node {assets}/checks/skip-reasons.mjs {scope}`

## A test case body contains no `if`, `switch`, conditional operator, `&&`, `||` or `??`.

Pack.

A branch in a test means some runs do not check what the name promises. Split the cases.

Check: `node {assets}/checks/test-branches.mjs {scope}`

## Production code never detects that it runs under test, such as by reading `NODE_ENV`, `VITEST` or `JEST_WORKER_ID`.

Pack.

Code that behaves differently under test is not the code that ships, so its tests prove nothing about production.

Check: `node {assets}/checks/test-detection.mjs {scope}`

## Tests use `expect.assertions(n)` to declare their assertion count and never `expect.hasAssertions()`.

Pack.

A declared count fails when an assertion in a callback never runs. `hasAssertions` passes with one assertion of many.

Check: `node {assets}/checks/assertion-counts.mjs {scope}`

## A test never synchronizes with a sleep such as `setTimeout` or a `sleep` helper.

Pack.

A sleep is slow when the machine is fast and flaky when it is slow. Wait for the event or use a fake clock.

Check: `node {assets}/checks/test-sleeps.mjs {scope}`

## A test does not assert private helpers, internal data shapes, internal call counts, incidental copy or behavior owned by a dependency.

Pack.

A test of internals breaks on every refactor and passes when the real behavior breaks. Test through the public
interface.

## A test derives the expected value of a computed result from the specification and the original inputs, without the operation under test or its helpers.

Pack.

An expected value computed with the code under test agrees with any bug in it. Compute it independently.

## A reported check or test case is named for its guarantee, and never starts with a sequence marker such as `(a)`, `3.` or `step 2:`.

Pack.

A test named for its guarantee says what broke when it fails. A sequence marker says only where it was.

Check: `node {assets}/checks/test-names.mjs {scope}`

## Every case and hook of a test file is inside one top-level `describe` suite.

Pack.

One top-level suite names the unit under test and scopes its hooks. Loose cases and hooks mix across files.

Check: `node {assets}/checks/test-suites.mjs {scope}`

## An end-to-end scenario has its own function named for the one guarantee it protects, and the main function only starts, runs and stops.

Pack.

A scenario per guarantee fails with a name that says which guarantee broke.

## A test helper or fixture used by two test files is declared once in the package's test support folder and imported, never copied.

Pack.

A copied fixture is fixed in one file and stays broken in the other.
