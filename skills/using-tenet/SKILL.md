---
name: using-tenet
description: Use in a Tenet repository to plan edits, adopt rule packs, review a change, resolve findings and inspect past runs.
---

# Using Tenet

Tenet checks code against Markdown contracts and built-in rules. You make the edits.

## Setup

- Load `OPENROUTER_API_KEY` through the environment. Both `check` and `ask` require it and positive limits, even for replay and lookup. Missing credentials or invalid limits exit `3`. There is no offline review mode.
- Keep `.tenet/v2/` private and out of Git. Never edit its reports, snapshots or session logs.
- Bare `tenet` runs `status`. Preview adoption with `tenet sync --dry-run`. Only `sync` without `--dry-run` can update `tenet.toml`. Neither command runs a review.
- Install native tools and generate required inputs before checking. Tenet records missing prerequisites as gaps.

## Commands

```text
tenet status [path] [--json]
tenet sync [--dry-run] [--json]
tenet check [--base <ref>] [--all] [--fresh] [--json | --github]
tenet check <R42/F7|R42/C12> [message] [--json | --github]
tenet ask <R42|R42/F7|contract[#clause]> [question] [--json]
```

Use `--json` for one document on stdout. Progress goes to stderr. With `--github`, Tenet prints annotations and writes a summary without posting comments.

## Review an edit

1. Run `tenet status <path>` before editing or creating a file. Check the owner, rules, imports, hazards and verified examples. In JSON, `guide.policyWeight.applicableClauseWords` counts only the clauses that apply to this path.
2. Run `tenet check`. It compares staged, unstaged and untracked files with `HEAD`. Read the verdict and counts first. In JSON check `findings[].blocking`, `gaps` and `complete` separately.
3. Fix regressions (`new`). Leave inherited findings (`existing`) for a whole-repository audit unless they are in scope. An `unknown` comparison means the baseline is uncertain. A confirmed problem can still block. Follow the evidence for each affected file.
4. For grouped `TS2307` errors, install the named dependency or generate the missing file. Recheck before changing individual imports. JSON retains all locations.
5. Run `tenet check` again. An unaffected row needed no review. An unchanged pass still has valid evidence. An identical complete run can replay failures too. Use `--fresh` to bypass prior verdicts, probe receipts and analysis summaries.
6. Before merging, run `tenet check --base origin/main` locally. It compares against the Git merge base. Keep PR CI credential-free. Use `--all` separately to audit inherited debt and review advisory maintenance scores.

Preserve contracts, file roles and size limits. Get the required owner decision before weakening a rule.

## Ask or challenge

Use `tenet ask R42/F7 "What did the worker observe?"` to inspect the original evidence. A question requests a live answer. A lookup without a question returns the verified record. Neither changes the verdict.

To recheck a finding or an inconclusive claim, use its ID from the report.

```sh
tenet check R42/F7 "Guard runs in src/auth.ts line 14 before calling send()"
tenet check R42/C12 "Retry limit is enforced in config.ts"
```

Replies inherit scope and base. Omit `--base`, `--all` and `--fresh`. Tenet verifies your lead against files and tool results. Reversing a behavioral finding on unchanged code needs new evidence and independent confirmation. After two distinct unsuccessful challenges on unchanged inputs, change the code or consult the owner.

## Exit codes

The first matching condition wins.

| Exit | Meaning |
| ---: | --- |
| `130` | Caller cancelled. |
| `3` | Invalid invocation or configuration, missing credentials or operational failure. |
| `1` | A violation blocks the check, even with gaps, or sync was blocked. |
| `2` | Verification is incomplete without a blocking violation, or requested evidence is unavailable. |
| `0` | Check passed or another command succeeded. For `ask`, read `verdict` for the original result. |

## Models and limits

| Variable | Default |
| --- | --- |
| `TENET_COORDINATOR_MODEL` | `openai/gpt-6.1-terra:medium` |
| `TENET_WORKER_MODEL` | `meta/muse-ember-1.1:low` |
| `TENET_MAX_USD` | `25` |
| `TENET_MAX_TOKENS` | `200000000` |
| `TENET_MAX_WALL_MS` | `900000` (15 minutes) |

Use `vendor/model[:effort]`. An explicit worker effort pins it. Use positive integers for tokens and milliseconds. USD may be fractional.

Each run allows up to 8,192 calls and 1,024 worker starts. Of 96 concurrent requests, 81 are available for ordinary work and 15 stay available for confirmations and the coordinator.

For a refusal, inspect `diagnostics.terminalDenial.dimension` and `diagnostics.effectiveLimits` when present. Compare `diagnostics.peakPending` for in-flight reservations with `diagnostics.peakExposure` for the peak including settled and unresolved charges. Use `spend.actualUsd` for settled cost. Cumulative reservations include amounts already released.
