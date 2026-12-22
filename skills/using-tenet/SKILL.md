---
name: using-tenet
description: Use when working in a repository that uses Tenet (v1.15+) for contract checks, standards sync, pre-merge review, or run follow-up. Covers the four-command workflow, reply rechecks, exit codes, and model configuration.
---

# Using Tenet

Tenet is a live-LLM, check-only linter and PR reviewer for Markdown contracts and built-in rule packs. It reads your repository, runs checks and parallel AI workers, and reports **pass** (`0`), **fail** (`1`), or **inconclusive** (`2`). You own every edit.

## Setup

- `tenet check` and `tenet ask` require `OPENROUTER_API_KEY` and positive budget limits. Without them, Tenet exits `3`.
- There is no offline check mode and no zero-budget bypass.
- `tenet status` and `tenet sync` inspect local configuration and edit `tenet.toml` only. They make no LLM calls and run no reviews.
- Keep `.tenet/v2/` private and out of Git. It stores frozen manifests, reports, session logs, and cached probe results.

## Commands

```sh
tenet                                         # Show repository health and last check freshness
tenet status [path] [--json]                  # Plan an edit: scope, owners, imports, hazards, examples
tenet sync [--dry-run] [--json]               # Preview or adopt built-in rule packs in tenet.toml
tenet check [R42/F7|R42/C12] [message]        # Review HEAD vs working tree, or recheck one target
            [--base <ref>] [--all] [--fresh]
            [--json | --github]
tenet ask <R42|R42/F7|contract[#clause]>      # Read-only Q&A on a sealed run, finding, or clause
          [question] [--json]
```

- `tenet check` compares `HEAD` to your working tree (staged, unstaged, and untracked files). Use `--base origin/main` for committed branch changes before a PR, or `--all` for the whole repository.
- Use `--fresh` to bypass prior verdicts, cached probes, and saved analysis summaries. Do not combine `--base`, `--all`, or `--fresh` with a reply target like `R42/F7`.
- `--json` writes one document to stdout and progress to stderr. `--github` writes escaped annotations and a summary; Tenet never posts PR comments.
- `tenet ask` accepts a run (`R42`), a finding (`R42/F7`), or a contract/clause (`contract#anchor`). It cannot rerun commands or change verdicts.

## Agent Loop

1. **Before creating or editing files**, run `tenet status <path>`. Read the governing rules, owner, allowed imports, hazards, and any verified example before copying a nearby file.
2. **After editing**, run `tenet check`. Tenet runs parallel workers and reuses prior passes whose exact inputs did not change.
3. **When `tenet check` exits `1` (fail) or `2` (inconclusive)**:
   - If the finding is a real bug, fix the code and run `tenet check` again.
   - If you fixed a specific item, or want to point Tenet at missing context (such as a config value or guard in another file), reply to its handle:

     ```sh
     tenet check R42/F7 "Guard runs in src/auth.ts line 14 before calling send()"
     tenet check R42/C12 "Retry limit is enforced in config.ts"
     ```

     Tenet treats your note as an untrusted hint with zero evidentiary weight. It inspects the real files and probes, flips the item to `pass` only when independently verified, or pushes back with `file:line` counter-evidence. After two challenges with no new evidence, it escalates: change the code or ask the contract owner for a decision.
   - To understand why a past run flagged something without re-running checks, use `tenet ask R42/F7 "What did the worker observe?"`.
4. **Before merging a PR**, run `tenet check --base origin/main` locally with `OPENROUTER_API_KEY`. Keep GitHub Actions PR CI credential-free.

## Exit Codes

Checked in precedence order:

| Exit | Meaning |
| ---: | --- |
| `130` | Caller cancelled the run. |
| `3` | Missing `OPENROUTER_API_KEY` for `check` or `ask`, non-positive limit, invalid arguments/config, or operational failure. |
| `1` | At least one confirmed violation (even if gaps remain), or a blocked `sync`. |
| `2` | Incomplete verification or unavailable requested evidence, with no confirmed violation. |
| `0` | Requested scope completed with no violations or missing evidence. |

## Models and Limits

| Variable | Default | Purpose |
| --- | --- | --- |
| `TENET_COORDINATOR_MODEL` | `openai/gpt-6.1-terra:medium` | Directs review and answers follow-ups. |
| `TENET_WORKER_MODEL` | `meta/muse-ember-1.1:low` | Investigates claims and verifies findings. An explicit `:effort` suffix pins worker effort. |
| `TENET_MAX_USD` | `25` | Spend cap per run (must be > 0). |
| `TENET_MAX_TOKENS` | `20000000` | Token cap per run (must be > 0). |
| `TENET_MAX_WALL_MS` | `300000` | Wall-clock limit in ms (must be > 0). |

Use `vendor/model[:effort]` format for model overrides. Tenet no longer reads `TENET_REVIEW_MODEL` or `TENET_CHALLENGE_MODEL`.

## Guardrails

- Do not try to bypass checks or weaken contracts, roles, or size ceilings without explicit owner approval in `.contracts/decisions.yaml`.
- Do not hand-edit or commit `.tenet/v2/`.
- Do not treat exit `0` alone as permission to skip reading the governing contracts for files you change.
- Keep project-native tools (typecheck, lint, format, tests) available. Missing tools leave `inconclusive` gaps wherever review needs them.
