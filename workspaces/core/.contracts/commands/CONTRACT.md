---
id: core.commands
kind: boundary
owner: core
example: { path: src/cli/parse.ts, export: parse, shape: function }
governs:
  - "src/main.ts"
  - "src/cli/**"
  - "src/guide/**"
  - "schemas/**"
---

# Command interface

## Keep help independent of the repository. {#bootstrap}

Implements [Four commands](../../../../.contracts/product/CONTRACT.md#four-commands).

Load only definitions and argument decoding for `tenet --help`. Verify no repository reads, database work, grammar loads or provider initialization. Require warm standalone launch through help at p95 below 50 ms. Measure with the release binary in CI.

## Derive every format from one report model. {#renderers}

Implements [Immutable reports](../../../../.contracts/evidence/CONTRACT.md#sealed-report).

Compare text, JSON, JSONL, SARIF and GitHub output for the same run. Preserve finding identities, locations, clause references and outcomes across applicable fields. Render final results from the sealed report. Emit human progress on stderr, one schema-valid document on stdout for `--json` and versioned progress plus a matching terminal result for `--format jsonl`.

## Explain the scope of a check in JSON. {#check-summary}

Implements [Complete accounting](../../../../.contracts/evidence/CONTRACT.md#coverage).

Report native targets and reuse in `native`, nonblocking workspace warnings in `advisories` and the reason for incomplete verification in `completeness_reason`. Reconcile target identities and counts on replay.

## Explain each actionable finding. {#finding}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Identify the governing clause, source location, observed and expected behavior, consequence, guidance and evidence. Preserve the finding fingerprint across line shifts. Resolve the run and finding reference used by `ask` against exactly that assessment.

## Return the exit status determined by the run. {#exit-status}

Implements [Complete accounting](../../../../.contracts/evidence/CONTRACT.md#coverage).

Exercise each case and mixed outcomes in precedence order. Retain completed findings and account for outstanding work.

| Exit | Condition |
| --- | --- |
| 130 | The caller cancelled the operation. |
| 3 | Invalid invocation, configuration or operational failure. |
| 1 | At least one confirmed violation, even with gaps. |
| 2 | Incomplete requested verification with no confirmed violation. |
| 0 | The request succeeded with no violations or missing requested evidence. |

## Separate report verdicts from retrieval status. {#replay}

Implements [Compact evidence](../../../../.contracts/evidence/CONTRACT.md#compact).

Use `tenet.check/2`, `tenet.event/2`, `tenet.sync/2` and `tenet.status/2` for current results. Emit a single `tenet.error/1` document for JSON invocation and configuration errors. Keep progress on stderr. Test `--include-excluded` against the compact report and `--trace` against the detailed trace budget.

Return 1 for failed `status --strict` adoption validation or a blocked sync. Successful `status --run` retrieval replays the verdict unless `--no-replay-exit` selects retrieval status. Preserve the saved verdict in either case.
