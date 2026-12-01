---
name: core-boundaries
description: Which crate and which worker folder owns what, and what each may depend on.
governs:
  - crates/**
  - worker/**
kind: package
---

# Core boundaries

Tenet is one Rust binary and one Node worker that the binary embeds. Each part has one job and one owner.

| Crate             | Owns                                                                                        | May depend on                    |
| ----------------- | ------------------------------------------------------------------------------------------- | -------------------------------- |
| `tenet-contracts` | Formats on disk: `CONTRACT.md`, receipts, cases, questions, `tenet.toml`, discovery, hashes. | Nothing internal                 |
| `tenet-packs`     | Embedded packs and the one-way sync.                                                        | `tenet-contracts`                |
| `tenet-report`    | The report value, its three renderings and its JSON Schema.                                 | `tenet-contracts`                |
| `tenet-worker`    | Starting the Node worker and speaking the job protocol.                                     | `tenet-contracts`                |
| `tenet-engine`    | The loop: selection, the verdict cache, running jobs and folding events into a report.      | The four above                   |
| `tenet`           | The command model, argument parsing, the output streams, prompts and installers.            | All five                         |

| Worker folder | Owns                                                                       | May import                                         |
| ------------- | -------------------------------------------------------------------------- | -------------------------------------------------- |
| `protocol/`   | Request and event schemas, shared types, the clause id slug, glob rules.   | Nothing internal                                   |
| `sandbox/`    | Running one command in isolation.                                          | `protocol/`                                        |
| `cases/`      | Applying edits and trees for a case.                                       | `protocol/`                                        |
| `runner/`     | Running a clause's listed checks.                                          | `protocol/`, `sandbox/`, `cases/`                  |
| `agent/`      | The durable agent runtime, models, budget and replay.                      | `protocol/`                                        |
| `keeper/`     | The keeper's brief, tools and four jobs.                                   | `protocol/`, `agent/`, `sandbox/`, `cases/`        |
| `gate/`       | The exam.                                                                  | `protocol/`, `runner/`, `cases/`                   |
| `examiner/`   | Writing cases and the second reading.                                      | `protocol/`, `agent/`                              |
| `lead/`       | Sorting pieces, drafting, requiring, fixing and improving.                 | `protocol/`, `agent/`, `sandbox/`, `cases/`        |
| `jobs/`       | One handler per job, which wires the folders above together.               | Every folder                                       |

## Each crate depends only on the crates its row allows.

Derived from version 0.37, contract 003.

The dependency graph has no cycle. `tenet-packs`, `tenet-report` and `tenet-worker` do not depend on each other.

## Each worker folder imports only the folders its row allows, through that folder's `index.mts`.

Derived from the rebuild plan.

`gate/` receives a keeper as a `Decide` function and never imports `keeper/`. `jobs/` is the only folder that knows
every other one.

## Only `tenet-contracts` reads or writes a contract, a receipt, a cases file, a questions file or `tenet.toml`.

Derived from the rebuild plan.

## Only the `tenet` crate opens standard output or standard error.

Derived from version 0.37, contract 025.

Libraries return values and errors. They never print.

## Only `worker/agent/` sends a request to a model, and only `worker/sandbox/` starts a process that runs project code.

Derived from the checker's contract 001 in version 0.37.

## No crate or worker folder contains code for one programming language's toolchain.

Derived from the rebuild plan.

A check brings its own command, so Tenet needs no code that finds a Rust crate, a Go module or a Python path. Language
knowledge lives in packs.

## The rebuilt code keeps no path, name, flag or format for the sake of version 0.37.

Stated by @macromackie on 2026-11-30.

The current code is evidence and migration input. It is not a constraint.
