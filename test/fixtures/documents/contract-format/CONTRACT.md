---
name: contract-format
description: The files that make up a contract, a receipt, a project's settings and its local state.
governs:
  - crates/tenet-contracts/**
kind: package
---

# Contract format

A contract is a named folder that says what must stay true of some code. It follows the conventions of an agent skill
folder, so an agent that has never heard of Tenet can read the rules and follow them. The `tenet-contracts` crate is the
only code that reads or writes these formats in Rust. The worker receives contracts already parsed.

```text
tenet.toml                     pack, models, budget, and what is fixed
.contracts/                    contracts for the whole repository
  typescript-strict-types/     synced from the pack
  public-api-is-stable/        stated by you
packages/billing/
  .contracts/                  contracts for this package
    refunds/
      CONTRACT.md              what must stay true: you and Tenet edit this
      assets/                  what Tenet generated: committed, like snapshot tests
        checks/                scripts the keeper runs: tests, fuzzers, lint rules
        cases/                 the exam: planted bugs and equivalent rewrites
        notes.md               what the keeper has learned, including your answers
        questions.json         open questions for a person
        receipt.json           hashes and the last exam result
  src/refunds.ts
.tenet/                        local cache and keeper transcripts, safe to delete
```

## A contract is a folder named `.contracts/<name>/` that holds a `CONTRACT.md`.

Stated by @macromackie on 2026-11-30.

- A `.contracts/` folder governs the folder it sits in. That folder is the contract's **scope**. A `.contracts/` folder
  may sit at any depth, and the root one covers the whole project.
- `<name>` is lower-case kebab: `[a-z0-9]+(-[a-z0-9]+)*`, at most 64 characters. No number prefix.
- A name is unique across the project, because `tenet ask <name>` addresses a keeper by it.
- Discovery walks the project with the same ignore rules as git, and skips `.git`, `.tenet`, nested git repositories
  and symlinked or non-regular contract files.
- Other files directly in `.contracts/` (for example `index.md`) are ignored.

## `CONTRACT.md` starts with frontmatter that has `name`, `description` and `governs`.

Derived from the rebuild plan.

| Field         | Required | Value                                                                                          |
| ------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `name`        | yes      | Equal to the folder name.                                                                      |
| `description` | yes      | One line, at most 1024 characters. What the contract keeps true.                               |
| `governs`     | yes      | One glob or a list of globs, relative to the scope. A leading `!` excludes. `**` is allowed.   |
| `kind`        | no       | `function`, `machine`, `boundary` or `package`. Absent for a rule that is not about one piece. |
| `pack`        | no       | `<pack>@<version>`. Written only by pack sync.                                                 |

Any other key is an error. A glob may not start with `/` or contain a `.` or `..` segment. Files under a `.contracts/`
folder are governed only when a glob names `.contracts` explicitly. The document is at most 64 KiB and may not contain
git conflict markers.

## Every second-level heading in `CONTRACT.md` is one clause, and its text is the clause sentence.

Derived from the rebuild plan.

- The body has exactly one first-level heading, the title. Text between the title and the first clause is the contract's
  introduction.
- A clause sentence is plain text of at most 200 characters that ends with a full stop. Inline code is allowed.
- Text under a clause heading, after the source line, is the clause's prose: reasons, examples and reference. Deeper
  headings belong to that prose.
- A contract may have no clauses yet. It then has nothing to verify.
- The **clause id** is the slug of the sentence: lower-case it, replace every run of characters outside `[a-z0-9]` with
  one `-`, trim `-` from both ends, and cut to at most 64 characters at a `-` boundary. Two clauses of one contract with
  the same id are an error. The worker computes ids by the same rule, and both sides test against
  `protocol/fixtures/slug-vectors.json`.

## A clause names its source on the first line under its heading.

Derived from the rebuild plan.

| Source line                        | Source     | Who may change the clause                     |
| ---------------------------------- | ---------- | --------------------------------------------- |
| `Stated by <who> on <YYYY-MM-DD>.` | `stated`   | Only a person.                                |
| `Pack.`                            | `pack`     | A pack update. An edited copy becomes stated. |
| `Derived from <evidence>.`         | `derived`  | Tenet, with approval in the pull request.     |
| `Observed.`                        | `observed` | Tenet.                                        |

A clause with no source line is `stated` with no author or date, because a person wrote it by hand. When Tenet next
writes that clause it adds `Stated by <git user.name> on <today>.`.

## Parsing a contract and writing it back leaves a hand-written file byte for byte unchanged.

Derived from the rebuild plan.

The store exposes edits, not a full re-render: create a contract, add a clause, replace a clause's sentence and source,
drop a clause, and set `governs`. An edit changes only the bytes of the part it names. A new contract is rendered in the
canonical form shown below, with one blank line around headings.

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

## Refunding twice with the same request id changes nothing.

Derived from the doc comment on `refund()`.

## An empty batch returns an empty result.

Observed.
```

## A malformed contract is reported with its path and line, and no other contract is skipped because of it.

Derived from the rebuild plan.

Discovery returns every contract that parses and one located problem for each that does not. A problem names the file,
the 1-based line when one applies, and what is wrong in one sentence. The CLI draws it with the offending line.

## Everything Tenet generates for a contract lives in that contract's `assets/` folder.

Stated by @macromackie on 2026-11-30.

| Path                     | Holds                                                 | Written by                 |
| ------------------------ | ----------------------------------------------------- | -------------------------- |
| `assets/checks/**`       | Scripts and their helper files.                       | The keeper, or the pack.   |
| `assets/cases/<id>.json` | The exam cases of clause `<id>`.                      | The examiner, or the pack. |
| `assets/cases/<id>/**`   | File trees used by tree cases.                        | The examiner, or the pack. |
| `assets/notes.md`        | Keeper memory: local scope, exceptions, answers.      | The keeper and the CLI.    |
| `assets/questions.json`  | Open questions for a person.                          | The CLI.                   |
| `assets/receipt.json`    | Per clause: checks, exam result, and what settles it. | The CLI.                   |

These files are committed and reviewed like snapshot tests. Nothing generated is written outside `assets/`, the state
directory, or, for a fix, the project's own source files.

## `receipt.json` records, for each clause, its checks, its exam result and what settles it.

Derived from the rebuild plan.

```json
{
  "schema": "tenet.receipt/1",
  "contract": "refunds",
  "clauses": {
    "a-refund-never-exceeds-its-charge": {
      "sentence": "blake3:9f2c…",
      "checks": [
        {
          "run": ["node", "--test", "{assets}/checks/refund-cap.test.mjs"],
          "files": { "checks/refund-cap.test.mjs": "blake3:41aa…" }
        }
      ],
      "settled_by": "script",
      "exam": {
        "passed": true,
        "examiner": "openai/gpt-6.2-sol",
        "keeper": "deepseek/deepseek-v4.1-flash-1017",
        "cases": "blake3:77b0…",
        "results": [
          { "case": "as-is", "expected": "holds", "got": ["holds"], "by": "script" },
          {
            "case": "ceil-instead-of-floor",
            "expected": "violated",
            "got": ["violated"],
            "by": "script"
          },
          { "case": "inline-cap-helper", "expected": "holds", "got": ["holds"], "by": "script" }
        ]
      }
    }
  }
}
```

- `sentence` is the hash of the clause sentence. `files` maps each file the check needs, relative to `assets/`, to its
  hash. `cases` is the hash of `assets/cases/<id>.json`.
- `run` is an argument list. `{assets}` expands to the contract's assets folder and `{scope}` to its scope, both as
  paths inside the sandbox. The command runs with the scope as its working directory.
- `settled_by` is `script`, `reading` or `none`. The [gate](../gate/CONTRACT.md) decides it.
- `exam` is absent until an exam has run. `got` holds one answer for a script and three for a reading. `by` is `script`
  or `reading`.
- A synced pack contract also has `"pack": { "name": "typescript", "version": "1", "document": "blake3:…" }`, where
  `document` is the hash of the `CONTRACT.md` the pack shipped.
- The file has no timestamps, keys are sorted, and it ends with a newline, so the same exam writes the same bytes.
- A receipt entry is **current** when `sentence`, every hash in `files` and `cases` match the files on disk. An entry
  that is not current counts as `settled_by: none`.

## A cases file lists exam cases as edits to the governed code or as small file trees.

Derived from the rebuild plan.

```json
{
  "schema": "tenet.cases/1",
  "clause": "a-refund-never-exceeds-its-charge",
  "cases": [
    {
      "name": "as-is",
      "kind": "good",
      "expected": "holds",
      "why": "The code as it is.",
      "edits": []
    },
    {
      "name": "ceil-instead-of-floor",
      "kind": "bug",
      "expected": "violated",
      "why": "Rounding up lets a refund exceed its charge by one cent.",
      "edits": [
        { "path": "src/refunds.ts", "find": "Math.floor(cents)", "replace": "Math.ceil(cents)" }
      ]
    },
    {
      "name": "cap-in-new-file",
      "kind": "rewrite",
      "expected": "holds",
      "why": "The cap moves into a new file and keeps its value.",
      "edits": [
        {
          "path": "src/cap.ts",
          "find": "",
          "replace": "export const cap = (cents: number, charge: number): number => Math.min(cents, charge);\n"
        },
        {
          "path": "src/refunds.ts",
          "find": "Math.min(cents, charge)",
          "replace": "cap(cents, charge)"
        },
        {
          "path": "src/refunds.ts",
          "find": "export function refund(",
          "replace": "import { cap } from './cap.ts';\n\nexport function refund("
        }
      ]
    },
    {
      "name": "strict-null",
      "kind": "good",
      "expected": "holds",
      "why": "A correct example.",
      "tree": "cases/a-refund-never-exceeds-its-charge/strict-null"
    }
  ]
}
```

- `kind` is `good` (correct code), `bug` (a planted or present violation), `rewrite` (the same behavior written
  differently) or `fix` (a repair of a violation present today).
- A case has `edits` or `tree`, never both. An edit replaces one exact, unique occurrence of `find` in `path`, which is
  relative to the scope. `"edits": []` means the code as it is. Optional `line` or `occurrence` picks one of several
  matches. `tree` names a folder under `assets/` that is used as the whole scope.
- An edit whose `find` is empty adds a file: it creates `path` with `replace` as its whole text. The file must not
  exist, must lie under the scope and must match a `governs` glob. It may not be a path that a view hides or that Tenet
  owns: `.git`, the state directory, or anything under a `.contracts/` folder. Later edits of the same case may edit
  it. An empty `find` on a file that exists is refused. The edits of a keeper's `fix` follow the same rule.
- Pack contracts ship tree cases, because they are examined with no project.
- A case whose edits no longer apply is **stale**. A stale case makes the exam void for that clause.

## `questions.json` holds the open questions of a contract.

Derived from the rebuild plan.

```json
{
  "schema": "tenet.questions/1",
  "questions": [
    {
      "id": "q-3fa9c1d2",
      "clause": "an-empty-batch-returns-an-empty-result",
      "kind": "behavior_change",
      "asked_by": "keeper",
      "text": "export() used to return [] for an empty input. It now throws EmptyInput.",
      "detail": "Nothing in the docs or tests says which is intended.",
      "path": "src/export.ts",
      "line": 12,
      "options": [
        {
          "key": "y",
          "label": "intended: update the clause",
          "effect": { "do": "state", "sentence": "An empty batch throws EmptyInput." }
        },
        { "key": "n", "label": "not intended: restore the old behavior", "effect": { "do": "fix" } }
      ]
    }
  ]
}
```

- `kind` is one of `new_clause`, `failing_derived`, `behavior_change`, `split`, `disagreement`, `pack_update`,
  `unclear_bug`. `asked_by` is `keeper`, `lead` or `examiner`. `clause`, `detail`, `path` and `line` are optional.
- `id` is `q-` plus the first 8 hex characters of the BLAKE3 hash of `kind`, `clause` and `text`, so the same question
  is never stored twice.
- An effect is `state` (add or replace the clause with this sentence, as stated), `drop` (remove the clause), `note`
  (append `text` to the keeper's notes), or `fix` (change nothing in the contract; the code is wrong).
- Every question also offers skip, which is not stored. An answered question leaves the file. An empty list removes
  the file.

## `tenet.toml` at the project root holds the pack, models, budget, fixed constraints and exemptions.

Derived from the rebuild plan.

```toml
[pack]
use = ["typescript@1"]        # one string or a list

[[pack.exempt]]
path = "tools/vendored/**"
reason = "Locked copies of released tools. A hash check fails when a byte changes."

[[pack.exempt]]
contract = "typescript-naming"  # this one pack contract only
path = "src/wire.ts"
reason = "The wire format fixes these field names."

[models]
keeper = "deepseek/deepseek-v4.1-flash-1017"   # small and fast, one per contract
lead = "anthropic/claude-sonnet-5.5"           # large, one per run
examiner = "openai/gpt-6.2-sol"                # large, never the keeper's model

[budget]
usd = 5.00                    # ceiling for one command; --budget overrides it

[fixed]
suite = "npm test"            # this command must keep passing
surface = ["src/**"]          # names and paths here must not change; "all" means every file
reshape = "off"               # off, adapters or free

[[exempt]]
path = "packages/legacy/**"
reason = "Generated client, replaced when the importer is split."
```

Every table and key is optional, and the file itself is optional. The values above for `[models]`, `[budget]` and
`reshape` are the built-in defaults. An unknown key is an error with its line. Model ids resolve in this order: the
environment variables `TENET_KEEPER_MODEL`, `TENET_LEAD_MODEL` and `TENET_EXAMINER_MODEL`, then `tenet.toml`, then the
defaults.

An `[[exempt]]` path is governed by no contract. A `[[pack.exempt]]` path is governed by no contract that came from a
pack, and the project's own contracts govern it as before. A contract came from a pack when its frontmatter names one,
whether it still follows its pack or the project edited it. The lead treats a pack-exempt file as ordinary code, not as
an exempt piece. Both kinds of entry have the keys `path` and `reason`, and both are required. A path that is not a
valid glob is an error with its line.

A `[[pack.exempt]]` entry may also have the key `contract`, the name of one contract that came from a pack. Its path is
then governed by every pack contract but that one, and the project's own contracts govern it as before. The entry counts
for that contract wherever a `[[pack.exempt]]` entry counts: in the files the contract governs and in whether it applies
at sync. A `contract` that is not a contract name is an error with its line. `[[exempt]]` has no `contract` key.

## Local state lives in the state directory and is safe to delete.

Derived from the rebuild plan.

The state directory is `.tenet/` at the project root, or the path in `TENET_STATE_DIR`.

| Path                  | Holds                                                                  |
| --------------------- | ---------------------------------------------------------------------- |
| `verdicts.jsonl`      | The verdict cache. One line per clause verdict, appended under a lock. |
| `keepers/<contract>/` | Each keeper's saved conversation.                                      |
| `runs/<run>/`         | Durable state of a lead run, so a killed run resumes.                  |
| `private/`            | With `--private`: every contract folder, mirrored by scope path.       |

Deleting the state directory loses no verdict that cannot be recomputed. With `--private`, a contract for scope
`packages/billing` lives at `<state>/private/packages/billing/.contracts/<name>/`, discovery reads contracts from there
as well as from the tree, and no Tenet file is written to the tree.

## Hashes are BLAKE3 over file bytes with CRLF read as LF, written as `blake3:<hex>`.

Derived from `crates/tenet-contracts/src/lock/hashing.rs` in version 0.37.

The hash of a set of files is the hash of the sorted `path NUL hash LF` lines. This is how the governed files of a
contract are hashed for the verdict cache.
