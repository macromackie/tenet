---
name: python-testing
description: Python tests keep their assertions meaningful, deterministic and named for their guarantee.
governs:
  - "**/*.py"
---

# Testing

A test is worth what its failure tells you. Climb the verification ladder in order: prefer types and static checks
first, property-based tests on pure functions next, deterministic simulation on state machines, and thin tests against
fake boundaries. Avoid bloated, brittle example suites and slow boot-the-app end-to-end or Playwright harnesses. When
reshaping code, use temporary refactoring locks (`lock -> refactor -> verify -> remove`) and delete them once the
migration is verified. These clauses keep tests deterministic and their assertions plain, and keep production code from
knowing it is under test. Test files are `test_*.py`, `*_test.py` and `conftest.py`, and every file under a `test` or
`tests` folder.

## A skipped or expected-to-fail test names its reason.

Pack.

A skip without a reason outlives everyone who knew why it was added, and nobody dares remove it. Give
`pytest.mark.skip`, `skipif` and `xfail` a non-empty `reason=`, and `pytest.skip()` a message;
`unittest.expectedFailure` has no reason, so use `xfail`.

Check: `node {assets}/checks/skip-reason.mjs {scope}`

## A test function body contains no `if`, `match`, conditional expression, `and` or `or`.

Pack.

A branch in a test means some runs check less than others, and a test that passes for two reasons hides which one held.
Write one test per case, or parametrize. A comprehension filter counts as an `if`.

Check: `node {assets}/checks/test-branches.mjs {scope}`

## Production code never detects that it runs under test, such as by reading `PYTEST_CURRENT_TEST` or checking `sys.modules` for a test framework.

Pack.

Code that behaves differently under test is not the code the tests check. Inject the difference instead.

Check: `node {assets}/checks/test-detection.mjs {scope}`

## Tests assert with plain `assert` and `pytest.raises`, never with `unittest.TestCase` methods such as `self.assertEqual`.

Pack.

pytest rewrites plain `assert` to show both sides on failure, so one form gives the best report everywhere. A `TestCase`
subclass also hides the test from fixtures.

Check: `node {assets}/checks/unittest-asserts.mjs {scope}`

## A test never synchronizes with a sleep such as `time.sleep` or `asyncio.sleep`.

Pack.

A sleep is too long on a fast machine and too short on a loaded one, so the test is both slow and flaky. Wait for the
event itself, or inject a clock. `asyncio.sleep(0)` counts too.

Check: `node {assets}/checks/test-sleep.mjs {scope}`

## A test does not assert private helpers, internal data shapes, internal call counts, incidental copy or behavior owned by a dependency.

Pack.

A test of internals fails on every refactor that keeps the behavior, and teaches people to update tests without reading
them. Assert what a caller can observe.

## A test derives the expected value of a computed result from the specification and the original inputs, without the operation under test or its helpers.

Pack.

An expected value computed by the code under test agrees with any bug in it. Write the value out, or compute it another
way from the specification.

## A test function name never contains a sequence marker such as `step_2` or a leading number.

Pack.

Numbered tests imply an order that pytest does not keep, and the numbers say nothing about what is checked. Name the
behavior.

Check: `node {assets}/checks/sequence-names.mjs {scope}`

## A test helper or fixture used by two test files is declared once in the package's test support folder and imported, never copied.

Pack.

Copied helpers drift, and then two tests set up the same thing differently without anyone noticing.
