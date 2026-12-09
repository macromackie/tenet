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

A test is useful only if it fails when the guarantee breaks, and only then. Climb the verification ladder in order:
prefer types and static checks first, property-based tests on pure functions next, deterministic simulation on state
machines, and thin tests against fake boundaries. Avoid bloated, brittle example suites and slow boot-the-app end-to-end
or Playwright harnesses. When reshaping code, use temporary refactoring locks (`lock -> refactor -> verify -> remove`)
and delete them once the migration is verified. These clauses keep tests deterministic, assertions meaningful and
production code unaware of tests. Test files are named `*.test.*` or `*.spec.*`.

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

## A test helper or fixture used by two test files is declared once in the package's test support folder and imported, never copied.

Pack.

A copied fixture is fixed in one file and stays broken in the other.

## Tests substitute dependencies by injecting fakes, never by monkey-patching modules with `vi.mock`, `vi.doMock`, `jest.mock`, `jest.doMock` or `mock.module`.

Pack.

Module monkey-patching replaces a binding by its import path, so a moved import silently breaks the test or leaks state
across files. Inject a fake through the function or constructor interface instead.

Check: `node {assets}/checks/no-module-mocking.mjs {scope}`
