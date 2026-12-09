# Packs

A pack is Tenet's canonical view of one language, written as executable contracts. Built-in packs for TypeScript, Python, and Rust help teams and parallel agents converge on one codebase shape per language. Each pack covers strict types, hermetic boundaries with declared dependencies (in the style of the Bazel build system), and deterministic tests.

`tenet scan` syncs matching packs into your `.contracts/` folder. Synced packs are ordinary files that any agent can read without the `tenet` CLI installed. See [Philosophy](./philosophy.md) for why one canonical shape lowers entropy.

Each pack contract arrives with its checks and exam cases already made, so its keeper has passed its exam before it reaches you. The example pack is `typescript`.

## What is in a pack

A pack, as shipped inside the binary:

```text
typescript/
  pack.toml
  contracts/
    typescript-strict-types/
      CONTRACT.md
      assets/checks/
      assets/cases/
      assets/receipt.json
```

```toml
# pack.toml
name = "typescript"
version = "1"
description = "Tenet's opinion of a TypeScript codebase."
detect = ["tsconfig.json", "**/*.ts", "**/*.tsx"]
```

A pack is a folder with `pack.toml` and a `contracts/` folder of ordinary contracts. Every clause in a pack has the source `Pack.`. Packs are built into the `tenet` binary, so sync needs no network.

## How sync works

A pack applies to your project when any `detect` glob matches a file. Name the packs you want in `tenet.toml`:

```toml
[pack]
use = "typescript@1"
```

`typescript@1` is the pack name and its major version. A version the binary does not carry is an error that lists the versions it has. With no `tenet.toml`, `tenet scan` writes one that uses every pack that applies.

`tenet scan` copies each pack contract whose `governs` matches at least one project file into the root `.contracts/` folder. The copy carries `pack: <name>@<version>` in its front matter.

Sync is one-way. The pack never reads your edits back, and you never push changes to it. One rule decides what sync may touch: every file has one owner.

| File                                  | Owner        | On sync        |
| ------------------------------------- | ------------ | -------------- |
| `CONTRACT.md`, checks, cases, receipt | The pack     | Replaced.      |
| `notes.md`, `questions.json`          | Your project | Never touched. |

If you edit a synced `CONTRACT.md`, it becomes yours. Sync never replaces it again, its clauses count as stated, and the report says it no longer follows the pack.

A contract that no longer applies, or that a pack dropped, is removed only if you never edited it. A `notes.md` with content stays, and the report names the folder.

## Four ways to steer Tenet

| You do this                                                                 | Tenet does this                                                                                                                   |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Answer a question in `tenet review`                                         | Applies the option you pick, and records your answer in the keeper's notes.                                                       |
| Run `tenet require "Money amounts are integers in cents." packages/billing` | Adds a stated clause to the right contract, or starts one. Its keeper sits the exam and reports where the code violates it today. |
| Write a clause in a `CONTRACT.md` by hand                                   | Treats it as stated. The keeper writes checks for it on the next scan.                                                            |
| Set what is fixed in `tenet.toml`                                           | Treats the test suite, the names and the layout as constraints.                                                                   |

## Order of authority

Stated clauses outrank pack clauses. Pack clauses outrank derived clauses, and derived clauses outrank observed ones. When two keepers disagree about a change, the higher source stands, and Tenet raises a question about the lower one.

- Tenet may rewrite or drop an observed clause.
- Tenet may change a derived clause, with approval in the pull request.
- Tenet changes a pack clause only through a pack update. It never changes a stated clause.

If a stated clause is in your way, Tenet works around it and does not edit it.

## What is fixed

Everything under `[fixed]` in `tenet.toml` is a stated contract with its own keeper. These contracts are held in memory for the run and are not written to the tree.

```toml
[fixed]
suite = "npm test"
surface = ["src/**"]
reshape = "off"
```

- `suite` becomes the contract `fixed-suite`, with the clause "The fixed suite passes." Its check runs the command. No fix lands unless it passes.
- `surface` becomes the contract `fixed-surface`, with the clause "No existing name or path in the fixed surface changes." The value `"all"` means every file.
- `reshape` says how far Tenet may restructure code. Sorting code into the four kinds of piece never moves a file, so it is always allowed.

| `reshape`  | What Tenet may do                                                            |
| ---------- | ---------------------------------------------------------------------------- |
| `off`      | Move, rename or split nothing. Find and fix only. This is the default.       |
| `adapters` | Rebuild the core in the four kinds. Keep every fixed name as a thin adapter. |
| `free`     | Move and split code into the four kinds.                                     |

To keep code out of Tenet's way, add an `[[exempt]]` entry with a `path` and a `reason`. The home screen counts exempt code.
