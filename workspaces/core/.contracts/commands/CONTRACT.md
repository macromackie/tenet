---
id: core.commands
kind: boundary
owner: core
example: { path: src/cli/parse.ts, export: parse, shape: function }
governs:
  - "src/main.ts"
  - "src/cli/**"
  - "src/check/**"
  - "src/contracts/**"
  - "schemas/**"
scopes:
  bootstrap: ["src/main.ts", "src/cli/{main,index,help,definitions,parse,program,io}.ts"]
  live: ["src/cli/{check,progress,renderer,io,program,runtime}.ts", "src/check/**"]
  renderers: ["src/cli/**", "src/check/**", "schemas/**"]
  check-summary:
    - "src/cli/{check,render/**}"
    - "src/check/**"
    - "src/contracts/planning/{plan,plan-schema,plan-tables,checklist}.ts"
    - "schemas/**"
  finding: ["src/cli/{check,render/**}", "src/check/**", "schemas/**"]
  exit-status:
    - "src/cli/{exit,failure,check,ask,sync,program,runtime,parse}.ts"
    - "src/check/**"
    - "schemas/**"
---

# Command interface

## Keep startup independent of the repository. {#bootstrap}

Implements [Four commands](../../../../.contracts/product/CONTRACT.md#four-commands).

Resolve help and version before loading repository services, parsers, storage or providers. Measure standalone warm help p95 below 50 ms in CI. Exercise bare `tenet`, hypothetical placement, malformed arguments and conflicting output options.

## Show only committed checklist progress. {#live}

Implements [Row outcomes](../../../../.contracts/evidence/CONTRACT.md#outcomes).

Paint discovery promptly on interactive stderr. Watch committed Pi document updates. Show run, comparison, elapsed time, settled rows over the true total, worker activity and pending probes. Distinguish unaffected rows, verified reuse and fresh decisions. Keep confirmed diagnostics visible immediately while other work continues. Coalesce terminal redraws to at most 10 Hz.

Test narrow terminals, a slow worker, mixed failure and gaps, and cancellation. Restore the cursor on every exit. Send durable milestones and new diagnostics to pipes without cursor controls. A partial child report cannot advance the settled count.

## Derive all output from the same report. {#renderers}

Implements [Immutable reports](../../../../.contracts/evidence/CONTRACT.md#sealed-report).

Render the final text, JSON and escaped GitHub Actions annotations from one immutable result. Compare verdict, finding IDs, locations, evidence and gaps across views. Give a readable, evidence-backed reason for reopening each row. Group snapshot and probe changes without exposing internal keys. Keep progress on stderr. With `--json` write exactly one schema-valid document to stdout, including a single structured error on invalid input. With `--github` summarize off-diff issues and gaps. Never post to a PR.

## Explain the scope of a check in JSON. {#check-summary}

Implements [Complete accounting](../../../../.contracts/evidence/CONTRACT.md#coverage).

Include run and lineage, base, frozen head, scope, rows with origin and reason, claim coverage, findings, evidence handles, gaps, warnings, probe launches and hits, elapsed time, usage, cost, completeness and exit. Preserve stable machine reasons. Optional bounded diagnostics may summarize phases, tasks, reports, compaction, retrieval and cache usage. Mark partial collection, including process-local statistics after resume. Keep charges authoritative in the ledger. Reconcile identities and totals against the plan. Test an empty diff, a whole-repository audit, exact replay and a stale checkout.

## Explain each actionable finding. {#finding}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Lead with the trigger and consequence in a short PR review comment. Show the governing requirement, verified path and range, observed and expected behavior, corrective advice, evidence and an `ask` reference. Group one cause across clauses. Keep fingerprints stable across line shifts and distinguish separate occurrences. Render native diagnostics even if the coordinator never responds.

## Return the exit status determined by the run. {#exit-status}

Implements [Row outcomes](../../../../.contracts/evidence/CONTRACT.md#outcomes).

Evaluate the following conditions in order. Test each one and mixed outcomes. Retain completed findings and outstanding work. A blocked sync returns 1. An answer identifies the recorded verdict separately from the success of the question.

| Exit | Check result |
| --- | --- |
| 130 | The caller cancelled. |
| 3 | Invocation, configuration or operation failed, including publication failure. |
| 1 | At least one violation is confirmed, even with gaps. |
| 2 | Requested work is incomplete with no confirmed violation. |
| 0 | The requested scope is complete and clean. |
