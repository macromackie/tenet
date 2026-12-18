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

Run `mise run check` through `scripts/check.ts`. Derive CI jobs and the public profile from the same suites. Discover every test file, including new core files outside the balanced groups. CI runs fast unit tests and grader integrity certification via in-process dependency injection only. Evaluations (`mise run eval` and `.github/workflows/eval.yml`) always run live against OpenRouter with strictly positive budgets; never gate them behind a `live=true` toggle or an `offline-dev` plan. Keep native qualification explicit. Compare the public export with the shared guarantees and reject any loss.

## Match every required guarantee to completed work. {#execution-parity}

Implements [Complete accounting](../evidence/CONTRACT.md#coverage).

Rebuild the plan independently of job output. Match tree, profile, plan, inputs, selected members and actual completions. Require a successful process and positive test evidence. Reject missing, duplicate, unexpected, failed, skipped or stale work. Repeated build prerequisites earn no extra credit. Reuse requires an original pass for identical inputs. Test an omission hidden by a duplicate.

## Verify tools before relying on them. {#reproducible-inputs}

Implements [Standalone distribution](../distribution/CONTRACT.md#standalone).

Pin the toolchain and install the frozen dependency lock. Typecheck orchestration scripts. Check the packaging interpreter and verify the Linux isolation executable against the architecture-specific digest, even when preinstalled. Verify downloaded bytes before installation and exercise isolation on the runner. Distribution owns native qualification and archive comparison.

## Compare timings only for equivalent successful runs. {#comparable-timing}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Record elapsed time per guarantee. Compare matching profiles, plans, runner platforms, toolchains and cache conditions. Separate setup and installation from execution, wall time from runner minutes, and fresh passes from reused or incomplete work. Keep standalone latency samples isolated from other test workers. Use CI for sustained measurements. Report missing evidence before drawing performance conclusions.

## Protect feedback latency at equal coverage. {#feedback-latency}

Implements [Concurrent work](../engineering/CONTRACT.md#parallel-work).

Measure elapsed wall time through completion. For CI, measure the critical path from the first job starting through the final Check result. Report setup separately. Time live runs from startup through all mandatory accounting, reconciliation and publication. Report secondary generation-index audit latency separately, including any explicit wait.

Distinguish time spent in review, agent-invoked probes, maintenance and finalization. Record first dispatch, last execution, resource waits, model turns, retries, cache usage and unresolved exposure. Use timestamps to identify overlap.

| Feedback loop | Target |
| --- | ---: |
| `mise run check -- --quick` | < 5s |
| `mise run check -- --changed` | < 15s |
| Full local `mise run check` | < 90s |
| CI Check | < 60s |
| Focused live `tenet check` on a fresh change | < 40s |
| Live `wave5-smoke` | < 90s |

Investigate misses against the last comparable run. Identify the slowest dependency chain and verify the fix on the same workload. Never meet a target by cutting coverage, substituting replay for fresh review, downgrading models or shrinking [runaway limits](../engineering/CONTRACT.md).

## Keep live evaluation settings aligned with core. {#eval-settings}

Implements [Model freshness](../engineering/CONTRACT.md#model-freshness).

Pin the coordinator, follow-up answers, coding and repairs to `openai/gpt-6.1-terra:low` and workers and rubric judgments to `meta/muse-ember-1.1:low` in routine evals. At each refresh, compare the workflow and plan with the resolved model and effort for every role. Qualify the production coordinator and discretionary worker effort separately.

Run one candidate by default in Tracks A and C. Require distinct treatments and counterbalanced order for explicit comparisons. Keep Track B’s B0–B4 assistance conditions and pair B4 with B0 and B3. Preserve Track D’s ordered edits, delayed questions, warm and cold controls and recovery checks.

Attest every attempt against its planned fixture and executable digests, models and effort, including unpaired attempts. Verify the model and reasoning effort on each outgoing request against its assigned role. Reject mismatches before awarding credit.

Before dispatch, show attempt count and worst-case exposure across all stages, including conditional work, beside the authorized positive run cap. Flag underfunding explicitly. Preserve delegation headroom and all scheduled arms. Report any stages left unfunded.

Require authenticated inline OpenRouter billing receipts for credit. Verify provider-reported terminal usage and cost against each request observed by the runner’s transport. Reconcile all mandatory charges and unresolved reservations before publication.

Audit `/api/v1/generation` asynchronously. Allow post-hoc `reconcile` without inference or an explicit `--wait-receipts` at run time. Indexing lag alone leaves settled spend and credit intact. Withhold credit for missing terminal usage. Automatically quarantine contradictory receipts and revoke affected credit.
