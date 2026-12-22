# Tenet

Tenet reviews code against your Markdown contracts and built-in rules. It reports confirmed violations and missing evidence. You make the edits.

`tenet check` and `tenet ask` require `OPENROUTER_API_KEY` for live OpenRouter access. Token, spend, and time limits have positive [defaults](#models-limits-and-cli-reference). Missing credentials or invalid limits exit `3`. There is no offline review mode.

## Quickstart

Install the standalone binary with [mise](https://mise.jdx.dev). Linux requires glibc.

```sh
mise use -g github:macromackie/tenet
tenet --version
```

Alternatively, download `tenet-<target>.tar.gz` and `SHA256SUMS` from [GitHub Releases](https://github.com/macromackie/tenet/releases). Choose `darwin-arm64`, `darwin-x64`, `linux-arm64`, or `linux-x64`. Verify the checksum before installing. This example uses Apple silicon.

```sh
grep -F tenet-darwin-arm64.tar.gz SHA256SUMS | shasum -a 256 -c -
tar -xzf tenet-darwin-arm64.tar.gz
mv tenet /usr/local/bin/tenet
```

Substitute your archive name in both commands. On Linux, use `sha256sum -c -` in place of `shasum -a 256 -c -`.

In your Git repository, load `OPENROUTER_API_KEY` from your secret manager. Add `.tenet/` to `.gitignore` before your first check to keep local history private.

```sh
tenet sync --dry-run
tenet sync
tenet check
```

Commit `tenet.toml` and the `.gitignore` change.

## Day-to-day workflow

### Check before editing

```sh
tenet status src/providers/mail.ts
```

Use `status` on an existing or planned path to see its owner, allowed imports, and a verified example when available. Bare `tenet` shows repository health and the last check’s freshness. Neither `status` nor `sync` runs a review.

Read adopted rules before copying nearby code. For example, a rule can recommend named inputs for a new TypeScript function even when older neighbors use positional arguments. Keep callback signatures required by external APIs.

### Review changes

```sh
tenet check
```

By default, `tenet check` compares your working tree with `HEAD`, including staged, unstaged, and untracked files. Use `--all` to audit the whole repository even when the working tree is clean.

Each contract and adopted rule gets one checklist row. Tenet starts compilers and linters alongside the coordinator. Workers share tool results and can read up to eight file or diff excerpts in one request. Larger assignments start first. As soon as a reviewer proposes a behavioral failure, a fresh worker can investigate independently. Both must identify the same cause at the same location for the finding to block.

### Read the result

Progress goes to stderr. In the [website example](workspaces/web/content/quickstart.ts), Tenet reports a misplaced helper while other checks are still running.

```text
FAIL  R1/F1  src/shared/retry.ts:1  Unowned directory src/shared/
R1  8/8 settled
```

The final report starts with the verdict, finding counts and gaps. The same check exits `1` because the helper violates a rule. A separate row remains inconclusive because the project lacks a dependency map.

```text
Tenet · Changes requested · R1
1 blocking · 1 new/regressed · 0 inherited · 0 comparison unknown
1 inconclusive row · 1 gap (1 distinct)
```

The report then shows the comparison, elapsed time, tokens, probe cache hits and spend. For automation, read `findings[].blocking` and `complete` separately in [`tenet check --json`](workspaces/core/schemas/check.schema.json).

| Finding `status` | What the comparison established |
| --- | --- |
| `new` | The violation appeared or got worse. |
| `existing` | An equivalent violation was already present. Change checks set it aside. Whole-repository audits include it. |
| `unknown` | Tenet could not establish a baseline. A confirmed violation in the current code can still block. |

Tenet keeps gaps in the baseline local when it can identify the affected files. For example, missing evidence for one import need not hide a regression in another package. Inspect `comparison.basis` and `comparison.reason` on a finding when available.

For TypeScript error `TS2307`, Tenet groups imports by missing dependency or generated file when it can verify the cause. Install the declared package or run the project’s generator, then check again. JSON keeps each affected location. A misspelled import can still be a code defect.

### Fix or challenge a result

Edit the code and run `tenet check` again. Tenet recomputes which rows the change can affect. It reuses prior passes only when their recorded inputs and dependencies still match.

| Row | Meaning |
| --- | --- |
| `unaffected` | The change cannot reach this contract. No new pass is granted. |
| `✓ unchanged since R41` | A prior pass still covers the exact inputs and dependencies. |
| `checking` | Work is open. A new caller can reopen a contract even if its own files did not change. |
| `inconclusive` | Evidence is missing. The report names the gap. |

After checking credentials and limits, Tenet can replay a verified, identical complete result without extra model calls. Replay preserves failures. An incomplete result cannot replay as complete, though eligible passes and analysis summaries may still be reused. Run `tenet check --fresh` to bypass cached verdicts, probe receipts, and summaries.

To challenge a `fail` or `inconclusive` result, reply to the finding or claim ID.

```sh
tenet check R42/F7 "Backoff already checks signal.aborted at line 80"
tenet check R42/C12 "See auth.ts line 14"
```

- A reply inherits the original comparison scope and base (omit `--base`, `--all`, and `--fresh`).
- Tenet treats your message as an untrusted hint and inspects the real files and probes.
- Reversing a behavioral finding on unchanged code requires new primary evidence and a fresh worker’s independent confirmation. A message cannot override a failing probe.
- Tenet may accept a verified correction, refute it with `file:line` evidence, or leave the issue unresolved. Repeating an identical reply can reuse the result.
- After two distinct unsuccessful challenges on unchanged inputs, Tenet directs you to change the code or consult the owner.

### Ask about past runs

```sh
tenet ask R42
tenet ask R42/F7 "What did the worker see during the wait?"
tenet ask 'mail.delivery#cancel' "Would cancelling the timer suffice?"
```

Without a question, `tenet ask` retrieves the verified record. A question requests a live answer based on recorded observations. Both forms require `OPENROUTER_API_KEY` and positive limits. Neither can rerun checks or change a verdict. To challenge a result, use `tenet check R42/F7 "reason"`.

Keep `.tenet/v2/` private and out of Git. It stores saved snapshots, reports, tool receipts, and session transcripts. Deleting it clears local history and cache without breaking future checks.

### Check a pull request before merging

```sh
tenet check --base origin/main
```

Run this locally with `OPENROUTER_API_KEY` before merging. Tenet compares your working tree with the Git merge base of `HEAD` and `origin/main`. Keep PR CI credential-free.

## Using Tenet with coding agents

Give your coding agent these steps.

1. Run `tenet status <path>` before creating or editing a file to check ownership, rules, and verified examples.
2. Run `tenet check` while iterating, and `tenet check --base origin/main` locally before merging.
3. Fix confirmed violations or point Tenet to evidence with `tenet check R42/F7 "reason"` or `tenet check R42/C12 "reason"`.
4. Use `tenet ask` only to inspect past evidence, never to claim a fix passed.
5. Fix the code without weakening rules or bypassing live review.

See the [using-tenet skill](skills/using-tenet/SKILL.md) for a reusable agent guide.

## Contracts, built-in packs, and periodic audits

Run `tenet sync --dry-run` to preview conflicts, missing coverage, and size debt before running `tenet sync`. Only `sync` edits `tenet.toml`, and it keeps your authored contracts and native tool configs intact.

New projects start with applicable `@1` packs. Upgrades preserve existing selections. This complete `tenet.toml` example uses the stricter pack pair adopted here.

```toml
version = 1

[pack]
use = ["universal@3", "typescript@2"]

[policy]
profile = "strict"
filenameRoles = ["schemas", "constants", "errors", "types"]
```

Choose one version per family from `universal@1`–`3`, `typescript@1`–`2`, `python@1`, and `rust@1`. Later versions include earlier rules.

Together, `universal@3` and `typescript@2` enable 33 rules. For example, `verification-parity` follows shell branches, CI matrix choices and mise task selectors to check which tests actually run. For example, running the same test in both arms of an if/else counts once per invocation.

Tenet follows constant file URLs in dynamic imports and traces exported data through re-exports and functions that return their input. Hazard checks recognize raw SQL calls through typed SQLite callbacks. If a value cannot be resolved safely, look for a gap in the report.

With `filenameRoles`, a file like `mail-queue.types.ts` keeps its suffix while its stem stays kebab-case. Check planned paths with `tenet status src/mail-queue.types.ts`.

Add repository-specific rules in `.contracts/<name>/CONTRACT.md`.

```markdown
---
id: mail.delivery
kind: boundary
owner: mailer
governs: ["src/providers/**"]
---
# Mail delivery

## Keep retries with the provider. {#retry}
The mail provider owns its retry logic.
```

Use `tenet status` to find overlapping contracts and stale checks. Tenet ranks contracts by total words times the number of production files they govern. Inspect one path to see how much of that text applies.

```sh
tenet status src/providers/mail.ts --json
```

In `guide.policyWeight`, `words` counts whole documents and `applicableClauseWords` counts only matching clauses. For the distribution across production files, see `health.pressure.applicableClauseWordsPerFile` in `tenet status --json`. After editing policy, inspect `scopePreview` in `tenet sync --dry-run --json`.

The adopted size rules limit each production file to 300 lines and each function or method to 50 lines. An approved `ceiling_ratchet` in `.contracts/decisions.yaml` can preserve existing debt, and committed reductions lower the cap. If a ceiling approval goes stale, `status` and `check` exit `3`. Run `tenet sync --dry-run` to inspect the digests with the owner.

Provide your project’s native tools and generate required inputs before checking. Append a `[roles]` section to the configuration above to include an ignored TypeScript file for compilers and resolvers while skipping ordinary lint and format checks.

```toml
[roles]
generated = ["apps/web/src/routeTree.gen.ts"]
```

### Periodic audits

```sh
tenet check --all
```

Run `--all` to audit the whole repository, including inherited violations. `status` and `--all` compare test and production line growth over the change and up to 20 and 100 recent commits. They count additions, deletions, and changes in file roles. A pure rename adds no churn. Growth alone never requires deleting a test.

Audits highlight runtime import cycles and dependencies you could remove. One worker per sampled maintenance criterion scores the saved evidence as `1` (met) or `0` (missed). Scores never settle a row or change the exit code. Ordinary change checks skip scoring.

In `tenet check --all --json`, use `maintenance.testTrends` for test growth and `maintenance.trend` to compare maintenance scores. If no comparison is available, see `maintenance.trendAvailability.reason`.

## Models, limits, and CLI reference

| Role | Environment variable | Default |
| --- | --- | --- |
| Coordinator · directs review and answers follow-ups | `TENET_COORDINATOR_MODEL` | `openai/gpt-6.1-terra:medium` |
| Worker · investigates claims, verifies findings, scores maintenance | `TENET_WORKER_MODEL` | `meta/muse-ember-1.1:low` |

Worker effort starts at low. The coordinator may raise it for difficult assignments unless you explicitly pin the effort with a suffix, such as `TENET_WORKER_MODEL=meta/muse-ember-1.1:low`.

**Migration note.** Replace `TENET_REVIEW_MODEL` and `TENET_CHALLENGE_MODEL` with `TENET_WORKER_MODEL`. Tenet no longer reads the old variables.

Tenet targets **under 40 seconds** for a focused live check. Default limits guard against runaway work.

| Limit | Default |
| --- | ---: |
| `TENET_MAX_USD` | $25 |
| `TENET_MAX_TOKENS` | 200,000,000 tokens |
| `TENET_MAX_WALL_MS` | 900,000 ms (15 minutes) |

Both `check` and `ask` honor explicit overrides. Use positive whole numbers for tokens and milliseconds. USD may be fractional. Invalid limits exit `3`. A rejected credential stops further requests on that credential.

A run allows up to 8,192 model calls and 1,024 worker starts. Ordinary work can use 81 of 96 concurrent requests. The other 15 stay available for confirmations and the coordinator. Tenet estimates each request using the price tiers it could reach and reserves calls, tokens and spend to process the expected results. This reserve changes as work progresses.

### Understand a limit

In `tenet check --json`, compare peak usage with `diagnostics.effectiveLimits` when available.

- `spend.actualUsd` and `spend.actualTokens` count settled usage. `spend.reservedUsd` and `spend.reservedTokens` include every reservation, even after release. These cumulative totals can exceed the caps.
- `diagnostics.peakPending` shows the most tokens and dollars reserved at once for requests in flight. `diagnostics.peakExposure` also accounts for settled usage and unresolved charges.
- `diagnostics.terminalDenial.dimension` identifies the constraint when Tenet refuses a request. Check `denialsByRole` and `denialsByDimension` under `diagnostics` for all refusals. A request can exceed the remaining budget before actual spend reaches the cap.

We review [model defaults](.contracts/engineering/CONTRACT.md) monthly and when OpenRouter adds or retires relevant models. Compare [verification targets](.contracts/verification/CONTRACT.md) only on complete runs with equivalent coverage.

### Commands

```text
tenet
tenet status [path] [--json]
tenet check [--base <ref>] [--all] [--fresh] [--json | --github]
tenet check <R42/F7|R42/C12> [message] [--json | --github]
tenet ask <R42|R42/F7|contract[#clause]> [question] [--json]
tenet sync [--dry-run] [--json]
```

- Bare `tenet` runs `tenet status`.
- `--json` writes one structured document to stdout and progress to stderr. See the [published schemas](workspaces/core/schemas) for each command and for errors. In check reports, `elapsedMs` and optional `diagnostics.prePublication` describe timing before publication.
- `--github` prints escaped annotations and writes the summary to `GITHUB_STEP_SUMMARY` when configured. Otherwise both go to stdout. Tenet never posts PR comments.
- Missing project-native tools leave gaps wherever review still needs them.

### Exit codes

| Exit | Meaning (in precedence order) |
| --- | --- |
| `130` | The caller cancelled. |
| `3` | Invalid invocation or configuration, missing required credentials, invalid limits, or operational failure including publication. |
| `1` | A blocking violation (even with gaps), or a blocked sync. |
| `2` | Incomplete review with no blocking violation, or requested historical evidence is unavailable. |
| `0` | The requested check is complete and clean, or another command succeeded. A successful `ask` can describe a failed check. |

## Build from source

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise run build
./workspaces/core/bin/tenet --version
```

Add `workspaces/core/bin` to your `PATH` to use the built binary. The standalone build uses Bun 1.5.0 ahead-of-time compilation (`compile.aot: true`), English-only locales, `disallowCodeGenerationFromStrings: "strict"`, and `aotAllowCodeFromDisk: false`. Independent clean builds for the same revision and target must produce byte-identical executables and compressed archives.

`mise run check` runs static checks and fast core tests. `mise run test` runs scripted Pi integration tests with responses injected in-process. `mise run web` builds the documentation site. `mise run release` qualifies the standalone binary.

Only the Factory checkout includes evaluation commands. `mise run evals test` tests the harness and certifies graders. `mise run evals` runs live OpenRouter evaluations with `wave5-smoke` by default.

### Factory reading order

1. Read the product brief to see what a developer gets from a check.
2. Follow the check through Architecture to find the module that owns your change.
3. Use Agent-optimal code to find a working example and its nearest test.

[Product contract](.contracts/product/CONTRACT.md) ·
[Contracts](.contracts/index.md) ·
[Verification](.contracts/verification/CONTRACT.md) ·
[License](LICENSE)
