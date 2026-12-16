---
id: verification
kind: boundary
owner: tenet
governs:
  - "mise.toml"
  - "tsconfig.json"
  - "mise-tasks/check"
  - "scripts/check*.ts"
  - "scripts/verify-bubblewrap.sh"
  - ".github/workflows/*.yml"
---

# Repository verification

## Define local and CI checks in one graph. {#authoritative-graph}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Run `mise run check` through `scripts/check.ts`. Derive CI jobs and the public profile from the same suites. Discover every test file, including new core files outside the balanced groups. Keep heavy offline evaluation and native qualification explicit. Compare the public export with the shared guarantees and reject any loss.

## Match every required guarantee to completed work. {#execution-parity}

Implements [Complete accounting](../evidence/CONTRACT.md#coverage).

Rebuild the plan independently of job output. Match tree, profile, plan, inputs, selected members and actual completions. Require a successful process and positive test evidence. Reject missing, duplicate, unexpected, failed, skipped or stale work. Repeated build prerequisites earn no extra credit. Reuse requires an original pass for identical inputs. Test an omission hidden by a duplicate.

## Verify tools before relying on them. {#reproducible-inputs}

Implements [Standalone distribution](../distribution/CONTRACT.md#standalone).

Pin the toolchain and install the frozen dependency lock. Typecheck orchestration scripts. Check the packaging interpreter and verify the Linux isolation executable against the architecture-specific digest, even when preinstalled. Verify downloaded bytes before installation and exercise isolation on the runner. Distribution owns native qualification and archive comparison.

## Compare timings only for equivalent successful runs. {#comparable-timing}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Record elapsed time per guarantee. Compare matching profiles, plans, runner platforms, toolchains and cache conditions. Separate setup and installation from execution, wall time from runner minutes, and fresh passes from reused or incomplete work. Keep standalone latency samples isolated from other test workers. Use CI for sustained measurements. Report missing evidence before drawing performance conclusions.
