---
name: packs
description: What a pack is, how it reaches a project, and who owns each synced file.
governs:
  - crates/tenet-packs/**
kind: package
---

# Packs

A pack is Tenet's built-in view of one language, written as a set of contracts. `tenet scan` syncs the ones that apply
into `.contracts/`. They are then plain files in the repository, so an agent with no Tenet installed can read and
follow them. Each arrives with its checks and exam cases already made, so its keeper is fast from the first day.

```text
packs/typescript/
  pack.toml
  contracts/
    typescript-strict-types/
      CONTRACT.md
      assets/checks/…
      assets/cases/…
      assets/receipt.json
```

```toml
# pack.toml
name = "typescript"
version = "1"
description = "Tenet's opinion of a TypeScript codebase."
detect = ["tsconfig.json", "**/*.ts", "**/*.tsx"]
```

## A pack is a folder with `pack.toml` and a `contracts/` folder of ordinary contract folders.

Stated by @macromackie on 2026-11-30.

A pack contract is a contract in the same format as any other. Its clauses all have the source `Pack.`, its cases are
tree cases, and its receipt records an exam that every clause passed when the pack was built.

## Packs are embedded in the `tenet` binary.

Derived from the rebuild plan.

Syncing needs no network and no second repository. A build script lists the files under `packs/` at the workspace root
and embeds them. `use = "typescript@1"` names a pack and its major version, and a version the binary does not carry is
an error that names the versions it has.

## `tenet scan` syncs each pack contract whose `governs` matches at least one project file into the root `.contracts/` folder.

Stated by @macromackie on 2026-11-30.

A pack contract applies when it governs at least one file that neither `[[exempt]]` nor `[[pack.exempt]]` takes out. A
`[[pack.exempt]]` entry with `contract` takes its files out of the contract it names only. A contract that governs only
such files is not synced, and one synced before is removed by the rule below. An entry whose `contract` names no
contract of the packs in `use` is an error that names the entry, and `scan` then writes nothing. A named contract that
is not synced because its entries take out every file is still a contract of its pack, so its entry stays valid. A pack
applies to a project when any `detect` glob matches a file that `[[exempt]]` and the entries without `contract` leave
in. `detect` lists the files the pack's contracts govern, so a pack never applies to a project where none of its
contracts would be synced. When `tenet.toml` is missing or its `[pack]` table has no `use`, the packs are not chosen
yet. `scan` then writes `use` with every pack that applies, into the `[pack]` table that is there or a new one at the
end, and changes nothing else in the file. `use = []` says the project wants no pack.

## A synced contract carries `pack: <name>@<version>` in its frontmatter.

Derived from the rebuild plan.

## Sync replaces a synced contract's `CONTRACT.md`, checks, cases and receipt, and never touches `notes.md` or `questions.json`.

Derived from the rebuild plan.

One rule replaces copy, update and three-way merge: every file has one owner. The pack owns what it shipped. The
project owns the keeper's notes, which hold local scope and exceptions.

## A synced `CONTRACT.md` that was edited by hand is never replaced, and its clauses count as stated.

Derived from the rebuild plan.

The receipt records the hash of the document the pack shipped. When the file on disk has a different hash, the contract
is the project's own. Sync leaves it alone and the report says it no longer follows the pack.

## A pack contract that no longer applies, or that the pack dropped, is removed only when it is unedited.

Derived from the rebuild plan.

Its `notes.md` is kept in place when it has content, and the report names the folder.

## Every clause in a shipped pack passes its own exam.

Derived from the rebuild plan.

The pack self-test runs the gate on every pack contract with its tree cases and its shipped checks. A clause that is
settled by reading is examined from recordings. A pack that fails the self-test does not build.
