---
id: verification
kind: boundary
owner: tenet
governs:
  - "mise.toml"
  - "tsconfig.json"
  - "mise-tasks/check"
  - "mise-tasks/test"
  - "mise-tasks/evals"
  - "scripts/check*.ts"
  - "scripts/pi-test.ts"
  - "scripts/evals-test.ts"
  - "scripts/verify-bubblewrap.sh"
  - ".github/workflows/*.yml"
---

# Repository verification

## Define local and CI checks in one graph. {#authoritative-graph}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

| Command | Responsibility |
| --- | --- |
| `mise run check` | Static checks, script tests, fast core tests and Factory knowledge validation |
| `mise run test` | Scripted Pi review integration tests |
| `mise run evals test` | Candidate build, eval harness tests and grader certification |
| `mise run evals` | Live OpenRouter `wave5-smoke` by default, with an $11 local cap |
| `mise run release` | Native standalone qualification |
| `mise run web` | Documentation site build |

Keep local check selection flag-free. CI uses internal job and reconciliation arguments. Derive CI jobs and the public profile from the same suites. Partition every core test file exactly once across `check`, `test` and `release`. Keep native qualification and web builds explicit. Compare public exports with the shared guarantees and reject any loss.

The eval commands and their orchestration files apply only in the Factory checkout. Automatic jobs test the harness and certify graders with in-process dependency injection. Manual dispatch runs the selected live plan. Require positive limits and forbid offline plans or switches between live and simulated review.

## Match every required guarantee to completed work. {#execution-parity}

Implements [Complete accounting](../evidence/CONTRACT.md#coverage).

Rebuild the plan independently of job output. Match tree, profile, plan, inputs, selected members and actual completions. Require a successful process and recorded completion of every selected test. Reject missing, duplicate, unexpected, failed, skipped or stale work. Repeated build prerequisites earn no extra credit. Reuse requires an original pass for identical inputs. Test an omission hidden by a duplicate.

## Verify tools before relying on them. {#reproducible-inputs}

Implements [Standalone distribution](../distribution/CONTRACT.md#standalone).

Pin the toolchain and install the frozen dependency lock. Typecheck orchestration scripts. Check the packaging interpreter and verify the Linux isolation executable against the architecture-specific digest, even when preinstalled. Verify downloaded bytes before installation and exercise isolation on the runner. Distribution owns native qualification and archive comparison.

## Compare timings only for equivalent successful runs. {#comparable-timing}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Record elapsed time per guarantee. Compare matching profiles, plans, runner platforms, toolchains and cache conditions. Separate setup and installation from execution, wall time from runner minutes, and fresh passes from reused or incomplete work. Report missing evidence before drawing performance conclusions.

## Protect feedback latency at equal coverage. {#feedback-latency}

Implements [Concurrent work](../engineering/CONTRACT.md#parallel-work).

Measure wall time through command completion. `diagnostics.prePublication` only covers work before publication. For CI, measure the critical path from the first job starting through the final Check result. Report setup separately. Time live runs from startup through all mandatory accounting, reconciliation and publication. Report secondary generation-index audit latency separately, including any explicit wait.

Distinguish time spent in review, shared probes, maintenance and finalization. Record first dispatch, last execution, resource waits, model turns, retries, cache usage and funds still reserved for requests whose cost is unknown. Use timestamps to identify overlap.

| Feedback loop | Target |
| --- | ---: |
| `mise run check` | < 15s |
| `mise run test` | < 20s |
| CI Check | < 60s |
| Focused live `tenet check` on a fresh change | < 40s |
| Live `mise run evals` (`wave5-smoke`) | < 90s |

Investigate misses against the last comparable run. Identify the slowest dependency chain and verify the fix on the same workload. Never meet a target by cutting coverage, substituting replay for fresh review, downgrading models or shrinking [runaway limits](../engineering/CONTRACT.md).

## Keep live evaluation settings aligned with core. {#eval-settings}

Implements [Model freshness](../engineering/CONTRACT.md#model-freshness).

Pin the coordinator, follow-up answers, coding and repairs to `openai/gpt-6.1-terra:low` and workers and rubric judgments to `meta/muse-ember-1.1:low` in routine evals. At each refresh, compare the workflow and plan with the resolved model and effort for every role. Qualify the production coordinator and discretionary worker effort separately.

Track A tests findings, B measures feature delivery, C checks policy authority and D tests continuity across edits.

Run one candidate by default in Tracks A and C. Require variants that differ in the feature being tested and vary execution order for explicit comparisons. Keep Track B’s B0–B4 assistance conditions and pair B4 with B0 and B3. Preserve Track D’s ordered edits, delayed questions, warm and cold controls and recovery checks.

Attest every attempt against its planned fixture and executable digests, models and effort, including unpaired attempts. Verify the model and reasoning effort on each outgoing request against its assigned role. Reject mismatches before awarding credit.

Distinguish the $11 local default from the $25 workflow cap. Before dispatch, show attempt count and maximum planned spend across all stages, including conditional work, beside the authorized positive run cap. Flag underfunding explicitly. Preserve delegation headroom and all scheduled arms. Report any stages left unfunded.

Require authenticated inline OpenRouter billing receipts for credit. Verify provider-reported terminal usage and cost against each request observed by the runner’s transport. Reconcile all mandatory charges and unresolved reservations before publication.

Audit `/api/v1/generation` asynchronously. Allow post-hoc `reconcile` without inference or an explicit `--wait-receipts` at run time. Indexing lag alone leaves settled spend and credit intact. Withhold credit for missing terminal usage. Automatically quarantine contradictory receipts and revoke affected credit.
