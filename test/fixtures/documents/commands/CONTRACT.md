---
name: commands
description: The whole command line: a home screen, seven verbs and five flags, declared once.
governs:
  - crates/tenet/**
kind: boundary
---

# Commands

The whole CLI is a home screen and seven verbs. An agent needs four sentences: read the contracts for the files you
touch, ask the keeper when you are unsure, add a clause when you add behavior, and stop only at exit 0.

| Command                             | What it does                                                                                                                                                                | Who works                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `tenet`                             | Shows the map and what needs you.                                                                                                                                           | Nobody                      |
| `tenet scan [path]`                 | Sorts code into pieces, drafts contracts, appoints and examines keepers, repairs checks that cannot be trusted, syncs the pack, and reports violations and proposed splits. | Lead, examiner, keepers     |
| `tenet check [path]`                | Asks every keeper whose code changed whether its contract still holds.                                                                                                      | Scripts first, then keepers |
| `tenet fix [contract or path]`      | Repairs violated clauses with patches that every affected keeper accepts.                                                                                                   | Lead, keepers               |
| `tenet review [question] [answer]`  | Walks the open questions one at a time, or answers one.                                                                                                                     | Nobody                      |
| `tenet require "sentence" [path]`   | Adds a stated clause to the right contract, or starts a new contract.                                                                                                       | Lead, keeper                |
| `tenet ask <contract> ["question"]` | Talks to a keeper. With no question, the keeper explains the state of its contract.                                                                                         | Keeper                      |
| `tenet improve [path]`              | Runs the whole loop on the weakest piece first, within a budget.                                                                                                            | All three                   |

## The CLI is a home screen and seven verbs: `scan`, `check`, `fix`, `review`, `require`, `ask` and `improve`.

Derived from the rebuild plan.

## The only flags are `--all`, `--json`, `--budget` and `--private`, beside `--help` and `--version`.

Derived from the rebuild plan.

`--all` covers the whole repository. `--json` prints the report as JSON. `--budget` takes dollars. `--private` keeps
contracts under the state directory. Every flag is accepted by every verb. The project root is the nearest folder at or
above the working directory that holds `tenet.toml`, else the git top level, else the working directory.

## No command or flag has an alias, and a removed name is an ordinary unknown-argument error.

Stated by @macromackie on 2026-11-30.

There is no backwards compatibility. `init`, `audit`, `status`, `show`, `record`, `log`, `export`, `validate`,
`doctor`, `contracts`, `skills`, `--deep`, `--offline`, `--replay` and `--from-audit` are gone.

## Commands are declared once in a command model, and the parser, the help text and the published reference all come from it.

Derived from repository contract 010.

The model lists each command's name, summary, arguments, flags, who works and examples. The reference is generated as
data at `docs/reference/cli.json` and as `docs/reference/cli.md`, and a test fails when either differs from the model.
Setting `TENET_BLESS=1` rewrites them.

## `tenet` with no arguments calls no model, starts no worker and changes no file.

Derived from the rebuild plan.

The home screen is computed from contracts, receipts, the verdict cache and `questions.json`. With no contracts it
shows what Tenet would do and the next command, `tenet scan`. It also says when Node or the sandbox is missing, which
replaces `doctor`.

## `tenet ask` never changes a contract.

Derived from the rebuild plan.

Only `tenet require` and `tenet review` change what a contract says. An agent can ask before it writes code, which is
cheaper than failing a check afterward.

## `tenet review` records each answer in the contract and in the keeper's notes, so the question is never asked again.

Derived from the rebuild plan.

On a terminal it walks the open questions one at a time. `tenet review <question id> <key>` answers one without a
prompt. `tenet review --json` lists them. An answer applies the option's effect, appends a line under `## Answers` in
`notes.md` with the date and the person's git name, and removes the question. When an effect changes a clause, its
keeper sits the exam again in the same command if a model key is set.

## `tenet scan` syncs the configured packs before it starts the worker.

Derived from the rebuild plan.

With no `tenet.toml`, `scan` detects the packs that apply and writes `tenet.toml` with them, and says so in the report.

## `tenet fix` applies a patch only when the file it was made from is unchanged.

Derived from version 0.37.

Each patched file names the hash of its original. A file that changed since is left alone and reported. With `--json`
the patch is applied the same way and is also in the report.

## `--private` keeps every Tenet file under the state directory and leaves the tree untouched.

Derived from the rebuild plan.

This is how Tenet runs on someone else's repository, and how the SWE-sweep runner keeps a submitted patch free of
Tenet's files. `tenet fix` and `tenet improve` still change project source.

## In a GitHub pull request run, `tenet check` also writes the pull request rendering to the job summary.

Derived from the rebuild plan.

When `GITHUB_STEP_SUMMARY` is set, the Markdown rendering is appended to that file. When `TENET_COMMENT_FILE` is set, it
is written there, and the published action posts it as one comment that it updates in place.

## A cancelled command stops its worker, keeps what was finished, and exits 130.

Derived from version 0.37.

## Tenet's own failure prints one located message on standard error and exits 3.

Derived from the rebuild plan.

A failure never prints a backtrace or a raw error chain. It says what failed, where, and what to do.
