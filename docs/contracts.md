# Contracts

A contract is a folder named `.contracts/<name>/` that holds a `CONTRACT.md`. It defines one canonical design and the invariants that must hold for a piece of code. Because contracts are plain Markdown committed next to the code, agents that have never heard of Tenet can read them and converge on the same structure without running the CLI. See [Philosophy](./philosophy.md) for how contracts fit the verification ladder.

```text
tenet.toml                     pack, models, budget, and what is fixed
.contracts/                    contracts for the whole repository
  public-api-is-stable/        stated by you
packages/billing/
  .contracts/                  contracts for this package
    refunds/
      CONTRACT.md              what must stay true
      assets/                  what Tenet generated, committed
        checks/                scripts the keeper runs
        cases/                 the exam: planted bugs and equivalent rewrites
        notes.md               what the keeper has learned
        questions.json         open questions for a person
        receipt.json           hashes and the last exam result
.tenet/                        local cache, safe to delete
```

A `.contracts/` folder governs the folder it sits in. That folder is the contract's scope. The root one covers the whole project. A name is lower-case kebab, like `refunds`, and unique in the project, because `tenet ask refunds` finds a keeper by it.

## CONTRACT.md

<!-- Example copied from the contract-format product contract, "canonical form" -->

```markdown
---
name: refunds
description: What must stay true of refunds in the billing package.
governs: src/refunds/**
kind: function
---

# Refunds

## A refund never exceeds its charge.

Stated by @macromackie on 2026-11-30.

## An empty batch returns an empty result.

Observed.
```

| Front matter  | Required | Value                                                              |
| ------------- | -------- | ------------------------------------------------------------------ |
| `name`        | yes      | Equal to the folder name.                                          |
| `description` | yes      | One line, at most 1024 characters.                                 |
| `governs`     | yes      | One glob or a list, relative to the scope. A leading `!` excludes. |
| `kind`        | no       | `function`, `machine`, `boundary` or `package`.                    |
| `pack`        | no       | `<pack>@<version>`. Written only by pack sync.                     |

Any other key is an error.

Every second-level heading is one clause. The heading is the clause sentence: plain text, at most 200 characters, ending with a full stop. Write it so that a good version of the code and a broken one give different answers. A vague sentence cannot be told apart from its violation, and its keeper fails its exam.

The first line under a heading is the source. Text after it is prose for readers, such as reasons and examples.

## Sources

| Source line                        | Source     | Who may change the clause                     |
| ---------------------------------- | ---------- | --------------------------------------------- |
| `Stated by <who> on <YYYY-MM-DD>.` | `stated`   | Only a person.                                |
| `Pack.`                            | `pack`     | A pack update. An edited copy becomes stated. |
| `Derived from <evidence>.`         | `derived`  | Tenet, with approval in the pull request.     |
| `Observed.`                        | `observed` | Tenet.                                        |

A clause with no source line is stated. Observed means the clause records what the code does today.

## Four kinds of piece

Tenet sorts code into four hermetic piece kinds, each a file or a folder. Each kind maps to a rung of the [verification ladder](./philosophy.md#the-verification-ladder) so parallel agents can edit and verify pieces independently.

| Kind       | What it is                                           | Verification role                                                                     |
| ---------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `function` | Logic with no input or output and no hidden state.   | Property-based tests and pure script checks across generated inputs.                  |
| `machine`  | Stateful logic written as an explicit state machine. | Deterministic simulation with injected clocks and faults, or formal specs (proposed). |
| `boundary` | The only code that touches the outside world.        | Thin adapter checks validating external I/O, serialization, and failure mapping.      |
| `package`  | A folder with a public surface.                      | Static abstract syntax tree (AST) and dependency-boundary scripts on public exports.  |

The `tenet` binary runs sandboxed check scripts, which may wrap property loops or simulation harnesses, rather than built-in formal-proof engines. Code that fits no kind is reported as `mixed`, with a proposed split. Code that cannot be split is exempt through `[[exempt]]` in `tenet.toml`.

## The assets folder

Everything Tenet generates for a contract lives in `assets/`. Commit it, and review it like snapshot tests.

| Path                     | Holds                                                 | Written by                 |
| ------------------------ | ----------------------------------------------------- | -------------------------- |
| `assets/checks/**`       | Scripts and their helper files.                       | The keeper, or the pack.   |
| `assets/cases/<id>.json` | The exam cases of clause `<id>`.                      | The examiner, or the pack. |
| `assets/notes.md`        | Keeper memory: local scope, exceptions, answers.      | The keeper and the CLI.    |
| `assets/questions.json`  | Open questions for a person.                          | The CLI.                   |
| `assets/receipt.json`    | Per clause: checks, exam result, and what settles it. | The CLI.                   |

Do not edit `cases/` or `receipt.json` by hand to get a green result. A change to a clause, a check or a case makes its receipt entry stale, and the clause is unverified until the next `tenet scan`.

## Add a clause

```sh
tenet require "Retries stop after three attempts." packages/api
```

`tenet require` adds a stated clause, written exactly as you gave it, to the nearest matching contract for that path. If none fits, it starts a new contract. The keeper then writes a check, sits the exam and reports where the code violates the clause today.

<!-- Screen copied from workspaces/core/test/fixtures/golden/require.txt -->

```text
holds  api-timeouts: Retries stop after three attempts.
  source    stated by @macromackie on 2026-11-30
  checked   by script

  updated  packages/api/.contracts/api-timeouts/CONTRACT.md                      added the clause
  created  packages/api/.contracts/api-timeouts/assets/checks/retries.test.mjs   check for the clause
  updated  packages/api/.contracts/api-timeouts/assets/receipt.json              the keeper passed its exam

1 clause: 1 holds   100% by script   $0.09   18.4s
```

A sentence that reads as an exception, such as "packages/legacy is exempt", goes to the keeper's notes under `## Scope` instead of becoming a clause. You can also write a clause by hand in `CONTRACT.md`. Tenet treats it as stated.

## tenet.toml

`tenet.toml` at the project root is optional, and so is every key in it.

```toml
[pack]
use = ["typescript@1"]

[models]
keeper = "deepseek/deepseek-v4.1-flash-1017"
lead = "anthropic/claude-sonnet-5.5"
examiner = "openai/gpt-6.2-sol"

[budget]
usd = 5.00

[fixed]
suite = "npm test"
surface = ["src/**"]
reshape = "off"

[[exempt]]
path = "packages/legacy/**"
reason = "Generated client, replaced when the importer is split."
```

The `[models]`, `[budget]` and `reshape` values shown are the defaults. `--budget` overrides `usd` for one command. An unknown key is an error with its line. [Packs](./packs.md) explains `[pack]` and `[fixed]`.

To keep files out of the pack contracts only, add a `[[pack.exempt]]` entry with a `path` and a `reason`. No contract that came from a pack governs those files, whether you edited it or not. Your own contracts still govern them. Without `use`, the packs are not chosen yet, and `tenet scan` writes `use` into the table.

To keep a file out of one pack contract, add `contract` with that contract's name. Every other pack contract still governs the file. `tenet scan` stops with an error when `contract` names no contract of the packs in `use`.

```toml
[pack]
use = ["python@1"]

[[pack.exempt]]
path = "tools/vendored/**"
reason = "Locked copies of released tools. A hash check fails when a byte changes."

[[pack.exempt]]
contract = "python-naming"
path = "src/wire.py"
reason = "The wire format fixes these field names."
```
