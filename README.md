# Tenet

Tenet is an AI linter and PR reviewer for your repository’s Markdown contracts and built-in rule packs. Run it alongside tools like `oxlint` and `oxfmt`: fast AI workers check rules that need judgment in parallel and report **pass** (`0`), **fail** (`1`), or **inconclusive** (`2`). You make the edits.

Running `tenet check` or `tenet ask` requires `OPENROUTER_API_KEY` and positive limits (otherwise exit `3`). There is no offline mode or zero-budget bypass.

## Models and limits

| Role | Environment variable | Default |
| --- | --- | --- |
| Coordinator · directs review and answers follow-ups | `TENET_COORDINATOR_MODEL` | `openai/gpt-6.1-terra:medium` |
| Worker · investigates claims, verifies findings and scores maintenance | `TENET_WORKER_MODEL` | `meta/muse-ember-1.1:low` |

By default, the coordinator can raise worker effort for a difficult assignment. An explicit suffix pins the effort. For example, `TENET_WORKER_MODEL=meta/muse-ember-1.1:low` keeps every worker at low effort.

**Upgrading** — Replace `TENET_REVIEW_MODEL` and `TENET_CHALLENGE_MODEL` with one `TENET_WORKER_MODEL` setting. Tenet no longer reads either old variable.

Tenet targets **under 40 seconds** for a focused live check. The default limits protect against runaway work. A healthy review needs room to delegate, retry and verify findings.

| Local check limit | Default |
| --- | ---: |
| `TENET_MAX_USD` | $25 |
| `TENET_MAX_TOKENS` | 20,000,000 tokens |
| `TENET_MAX_WALL_MS` | 300,000 ms (5 minutes) |

Set a lower positive limit to restrict spending or time. An exhausted budget can leave work inconclusive. Eval stages also need generous headroom within the authorized run cap.

We review [model defaults](.contracts/engineering/CONTRACT.md) monthly and when OpenRouter adds or retires relevant models. Routine evals pin the coordinator, follow-ups, coding and repairs to `openai/gpt-6.1-terra:low` and workers to `meta/muse-ember-1.1:low`. We qualify production effort settings separately. Compare [feedback targets](.contracts/verification/CONTRACT.md) only on complete runs with equivalent coverage.

## Review a change

```sh
tenet status src/providers/mail.ts
tenet check
```

Ask about a path before you create it. `status` inspects local configuration and contract scope: who owns a path, which imports are allowed and where to find a working example. Bare `tenet` shows repository health and the last check’s freshness. Neither `status` nor `sync` runs a check or review.

Read adopted rules before copying a nearby example. For instance, the placement guide can recommend named inputs for a new TypeScript operation even when most neighboring functions use positional arguments. Keep callback signatures required by an external API.

By default, `tenet check` compares your working tree with `HEAD`, including staged, unstaged and untracked files. Use `tenet check --base origin/main` to review committed branch changes for a PR, or `tenet check --all` for a full-repository audit. With a clean working tree, the default check has nothing to review.

Each authored contract and each adopted standard rule gets one row. The `pi-durable` coordinator can review a small edit directly or delegate related contracts to parallel workers. Only the coordinator and workers invoke deterministic scripts and probes during live review. A compiler error appears as soon as a probe confirms it.

The terminal follows committed updates at up to 10 Hz. This example shows a worker tracing cancellation while the compiler reports a separate problem.

```text
Tenet  R42   HEAD → working tree                   00:04.1
3/4 settled   1 unaffected · 1 unchanged · 1 failed

  billing.invoices    unaffected
✓ mail.templates      unchanged since R41
✗ typescript@1#tsc    TS2322   src/providers/send.ts:42:9
… mail.delivery       W2 tracing cancellation
```

A fresh worker investigates without seeing the first verdict or explanation. A behavioral finding blocks only when the worker independently confirms the same cause at the same occurrence. Here, both reviews trace the duplicate email to the missing cancellation check.

```text
FAIL  mail.delivery#cancel                              R42/F7
      src/providers/mail.ts:84:5

      Cancelling during backoff still sends a second email.
      retry() checks the signal before sleeping. If the caller cancels
      during the wait, line 84 sends again before checking the signal.
      Check cancellation after the wait and before sending.

      Evidence  mail.ts:76–85 · send.ts:31–39 · confirmed by W3
      Ask       tenet ask R42/F7 "Did the worker check retries?"
```

## Fix and recheck

Edit the code and run `tenet check` again. The Git comparison still covers your whole change. Tenet also compares the frozen files with the last check, including earlier uncommitted edits.

| Row | Meaning |
| --- | --- |
| `unaffected` | The change cannot reach this contract. It received no new pass. |
| `✓ unchanged since R41` | A prior pass still covers the exact inputs. |
| `checking` | Work is open. A new caller can reopen a contract even when its own files stayed the same. |
| `inconclusive` | Evidence is missing. The report names the gap. |

Tenet validates BLAKE3 manifests covering full policy text, governed files, transitive dependencies and callers, generated inputs and tool receipts. After validating live credentials and positive limits, an identical, complete, validated check replays its sealed result without redundant LLM calls and preserves any failures.

Even an incomplete check can reuse syntax and graph summaries. A tool that cannot resolve a dynamic import can reuse that exact limitation on identical inputs. The gap stays open. Use `tenet check --fresh` to bypass prior verdicts, cached probes and persistent analysis.

After edits the coordinator opens a linked session with at most 4,000 tokens of prior context. It can fetch exact hunks and worker observations on demand. Consequential fixes get independent verification before the reviewer sees the earlier verdict.

## Ask about evidence

```sh
tenet ask R42
tenet ask R42/F7 "What did the worker see during the wait?"
tenet ask 'mail.delivery#cancel' "Would cancelling the timer suffice?"
```

Use the IDs from your run. `tenet ask` requires `OPENROUTER_API_KEY` and strictly positive limits like `tenet check`. Answers cite recorded observations, including child sessions before compaction. A follow-up can fork a read-only conversation. It cannot rerun commands or change the verdict.

Keep `.tenet/v2/` private and out of Git. It holds frozen manifests, reports, coordinator and child JSONL sessions, tool calls, excerpts and output. Deleting it removes local history and reuse. You can still run a new check.

## Adopt standards

```sh
tenet sync --dry-run
tenet sync
```

Review the preview for conflicts, missing coverage and size debt before applying it. Only `sync` updates `tenet.toml`. It preserves authored contracts and native configuration. New projects start with the applicable `@1` packs for universal checks, TypeScript, Python and Rust.

Upgrading the binary preserves your selections. To adopt the rules used here, replace the existing pack selection in `tenet.toml`. Keep any other language packs you use.

```toml
[pack]
use = ["universal@3", "typescript@2"]
```

With `typescript@2`, add `filenameRoles = ["schemas", "constants", "errors", "types"]` under the existing `[policy]` table to allow those suffixes. Select only the roles you use. For example, `mail-queue.types.ts` keeps its suffix while its stem must still use kebab-case. Check a planned path with `tenet status src/mail-queue.types.ts`.

Select one version per family. This pair includes 33 rules. Each `@2` pack adds six rules to its `@1` ancestor. `universal@3` adds eight more.

- Five rules use agent-invoked deterministic probes for test integrity, automation reachability, static checks for automation, verification parity and failure dispatch by stable identifier.
- Three rules require semantic evidence for durable tests, configuration lifecycle and behavior ownership. When consolidating tests, show which surviving assertion still catches the original failure.

The added checks compare against the Git base on adoption. New or worsened violations block the change. Use `tenet check --all` to see inherited violations too.

Check `status` for overlapping scopes and stale bindings. Tenet ranks contracts by document words times the number of production files they govern. Two contracts can cover the same files and require different behavior. After a policy edit, inspect `scopePreview` in `tenet sync --dry-run --json` for files gaining or losing coverage.

The universal limits are 300 lines per production file and 50 per function. An approved workspace ratchet can preserve existing debt. A committed reduction lowers the allowance. New code keeps the strict limits. See [authority and adoption](.contracts/product/CONTRACT.md).

If a ceiling approval is out of date, `tenet status` and `tenet check` both exit 3. Run `tenet sync --dry-run` to compare the digests. Review the change with the owner before updating `.contracts/decisions.yaml`.

Provide the project’s native tools and generate any required inputs before checking. To include an ignored TypeScript route tree, add its literal path to the existing `[roles]` table in `tenet.toml`.

```toml
[roles]
generated = ["apps/web/src/routeTree.gen.ts"]
```

The compiler and resolver see this input. Ordinary lint and format checks omit it. Tenet records its contents or absence and leaves generation to you.

## Review maintenance trends

`tenet status` and `tenet check --all` compare test and production growth for the proposed change and up to 20 and 100 recent commits. If test code keeps growing faster and few tests retire, look for overlapping coverage. Check for partial history before drawing conclusions. Growth alone never requires deleting a test.

Growth warnings list up to three suites by added test lines. Reconcile the change in lines as `added - deleted + transfersIn - transfersOut`. A test moving into production transfers the surviving lines. A rename within tests adds no churn by itself.

A whole-tree audit ranks architectural campaigns. A `runtime-cycle` shows a closed chain of imports and a candidate edge to remove. For example, frequent edits to a shared dispatcher may suggest moving business decisions into each feature. Check the counterevidence first. A shared registration table can be the right design.

During `--all`, one worker judges each sampled criterion alongside semantic review. The worker uses only frozen evidence and must explain the effect on a cited consumer, test or implementation. A supported score is 1 (met) or 0 (missed). Missing or unsupported answers leave a gap and widen the score range.

Scores cannot settle a checklist row or change the exit code. Ordinary change checks make no rubric calls. Use the audit run ID with `ask --json` to inspect each judgment’s citations or gap. When two audits cannot be compared, read `maintenance.trendAvailability.reason`.

A denied credential stops further requests on that credential. In a check report, `spend.actualUsd` measures usage and `spend.reservedUsd` records the full amount reserved. Only unresolved reservations count toward the budget alongside measured usage.

Check time starts before discovery and runs through report preparation. Executed rows can overlap. Replayed, unchanged and unaffected rows take zero execution time. Use `--json` to inspect every gap and probe receipt. Look under `diagnostics.prePublication` for parser calls, summary hits and physical installation scans.

## Commands

```text
tenet
tenet status [path] [--json]
tenet check [--base <ref>] [--all] [--fresh] [--json | --github]
tenet ask <run[/finding] | contract[#clause]> [question] [--json]
tenet sync [--dry-run] [--json]
```

Missing project-native tools leave gaps wherever review still needs them. For automation, `--json` writes one document to stdout and progress to stderr. `--github` renders escaped annotations and a summary. Tenet never posts comments.

| Exit | Meaning, in precedence order |
| --- | --- |
| 130 | The caller cancelled. |
| 3 | Invalid arguments, configuration, missing `OPENROUTER_API_KEY`, non-positive budget limits or operational failure. |
| 1 | A violation was confirmed, even with gaps. A blocked sync also returns 1. |
| 2 | Verification is incomplete with no confirmed violation. |
| 0 | The requested scope completed cleanly. |

## Build

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise run build
./workspaces/core/bin/tenet --version
```

Add `workspaces/core/bin` to your `PATH` to use the standalone binary.

Run `mise run check` to verify the standalone binary, repository policy and unit test suites (unit tests exercise core and grader internals via in-process dependency injection). End-to-end evaluations (`mise run eval`) always run live against OpenRouter with positive budgets; there is no offline eval mode.

Routine evals run one candidate for findings (A) and policy changes (C). Track B compares coding assistance across B0–B4. Track D checks continuity across edits, warm runs and cold starts. Each attempt must match its planned fixture, executable, model and effort.

The [eval contract](.contracts/verification/CONTRACT.md) distinguishes a plan’s worst-case exposure from the authorized cap. A global scheduler admits ready stages across tracks as their reservations fit. Authenticated inline OpenRouter billing releases unused funds immediately. Delayed generation records can be audited later with `reconcile`. Missing terminal usage blocks credit and contradictory receipts revoke it.

[Product](.contracts/product/CONTRACT.md) ·
[Architecture](.contracts/engineering/CONTRACT.md) ·
[Contracts](.contracts/index.md) ·
[Verification](.contracts/verification/CONTRACT.md) ·
[License](LICENSE)
