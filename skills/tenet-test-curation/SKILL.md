---
name: tenet-test-curation
description: Write, review, or slim tests and evals, especially before committing a feature or refactor.
license: MIT
---

# Test curation

Investigate broadly during development. Commit the smallest durable suite that protects consequential behavior at the
lowest owning layer, plus any declared example tests. When running Tenet CLI commands alongside these steps, use Tenet
0.50.0 or later.

## Move checks onto the mechanical verification ladder

Start at the lowest-cost mechanical rung that proves an invariant, and escalate to Rungs 3–5 when risk demands it.
Rungs 1–3 and blind-examined keepers ship today; Rungs 4–5 are proposed escalation paths owned by the codebase:

1. **Compiler types, lints, abstract syntax tree (AST), and boundary checks**: make invalid states, broken signatures,
   and forbidden imports fail statically at compile or lint time.
2. **Targeted scripted contract checks (`assets/checks/`)**: verify deterministic behavioral assertions, serialization
   round-trips, and failure mapping inside a sandbox (especially on `boundary` pieces).
3. **Property-based testing (PBT) on `function` pieces**: check mathematical and domain invariants across generated
   inputs instead of piling up redundant hand-written examples.
4. **Deterministic simulation on `machine` pieces (proposed / codebase-owned)**: inject clocks, random seeds, and fault
   schedules (in the style of Antithesis, an autonomous deterministic simulation testing platform) to exercise retries,
   timeouts, and recovery reproducibly.
5. **Formal specifications and proofs (proposed / codebase-owned)**: back critical `machine` protocols with TLA+
   (Temporal Logic of Actions), Quint (an executable TLA+ language), or Lean 4 (an interactive theorem prover).

Reject bloated, brittle suites. Never boot an entire application stack or run headless browser harnesses such as
Playwright in continuous integration (CI) to verify business rules, parsing, or state transitions that belong in a pure
`function` or `machine`. Reserve local browser inspection for layout, navigation, and interactive checks during
development, keeping only small automated smoke checks for broken URLs or missing published artifacts.

## Temporary refactoring locks

Before a risky structural refactor, use the `lock -> refactor -> verify -> delete` cycle:

1. **Lock**: write temporary characterization tests that pin the existing observable behavior you intend to preserve.
2. **Refactor**: restructure the implementation into explicit `function`, `machine`, `boundary`, and `package` pieces.
3. **Verify**: run the lock tests alongside the permanent suite and contracts until every invariant holds.
4. **Delete**: remove the temporary refactoring locks before committing so permanent suite size decreases instead of
   accumulating scaffolding.

## While developing

Use temporary tests, detailed assertions, probes, live evals, terminal recordings, and manual browser checks freely.
Keep exploratory work local until you know which checks deserve ongoing maintenance. Manual verification is useful
evidence; record what you actually observed.

## Before committing

For each retained test or eval case other than a declared example test, name the consequential failure, the gap in
existing coverage, and the smallest clear protection. Consider fixtures, setup, dependencies, runtime, and failure
diagnosis together. Prefer extending an existing representative flow when it covers the gap clearly; keep a separate
case when it exposes a distinct failure. Explore combinations temporarily rather than retaining every variation
encountered during development.

Remove duplicated coverage and assertions about incidental wording, formatting, helper calls, or private data shapes.
Test a guarantee at its owning boundary; repeat it at integration level only when the wiring can fail independently.
Use explicit synchronization for concurrency tests. A timeout bounds a hung test; it should not define expected timing.

The packs' `typescript-testing`, `python-testing` and `rust-testing` contracts hold the rules for assertions,
determinism and test names. This skill decides which tests to keep.

Do not optimize a test count or combine unrelated scenarios into one large test. Keep only assertions needed to tell
whether the important result is correct. Types and clear implementation can carry straightforward structure.

Before deleting a meaningful check, identify duplicate protection, a superseded requirement, or why development-only
verification is sufficient. A slow or failing case alone is not grounds for removal. Never conceal a regression.
For critical coverage you change, temporarily break the protected behavior, see the check fail, then restore the code.

Remove temporary harnesses and generated artifacts before committing. Preserve useful reports outside tracked source
and summarize local verification in the delivery notes. A recorded live run is evidence, not a permanent guarantee.

## Evals

Use the repository's eval guidance, when available, for fixture selection, grader audits, and controlled comparisons.
Keep the existing runner and fixture format. Use deterministic offline checks for budgets, validation, state transitions,
and reports; small model comparisons for semantic decisions; full reviewer evals for the combined workflow. A lower
layer cannot establish the higher layer's quality. Run repository-required validation for judgment changes.

Pair a meaningful failure with a valid counterpart when overflagging is plausible. Keep expectations outside assessed
inputs and include relevant expected-clean outcomes. Model variation is a measurement, not flaky deterministic behavior:
do not assert exact confidence, retry until green, or trim difficult cases to improve scores.

## Examples

- [Rust](references/rust.md): property-based checks, deterministic state-machine simulation, and protocol assertions.
- [TypeScript](references/typescript.md): property-based checks, deterministic simulation, and non-brittle UI checks.

Run the checks required by the repository instructions. Explain removed coverage and any accepted limitation.
