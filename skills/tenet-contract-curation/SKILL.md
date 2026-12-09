---
name: tenet-contract-curation
description: Write or revise a Tenet contract by hand, including its clauses, source lines and governs globs. Use when asked to add, reword, split or scope rules in a .contracts/<name>/CONTRACT.md.
license: MIT
---

# Contract curation

A contract is a folder `.contracts/<name>/` that holds a `CONTRACT.md`. Every second-level heading in it is one
clause, and the heading text is the clause sentence. Good contracts eliminate arbitrary choice ("one right way") so
every engineer and coding agent converges on one canonical design, even without the CLI installed. These steps need
Tenet 0.50.0 or later.

## Choose how to add a rule

- **One new rule:** run `tenet require "One sentence." <path>`. Tenet adds it as a stated clause to the contract that
  fits the path, or starts a contract. Its keeper then writes a check and sits the exam in the same command.
- **Several related rules, a rewording or a split:** edit `CONTRACT.md` by hand. Tenet treats a clause you write as
  stated.
- **A local exception,** such as "the legacy folder is exempt": write it under `## Scope` in the contract's
  `assets/notes.md`. An exception is not a clause.
- **A synced pack contract** (it has `pack:` in its frontmatter): do not edit it to change one project's rules. An
  edited copy stops following the pack. Write the project's scope and exceptions in its `assets/notes.md` instead.

## Write a clause

State what is true of the code, in one plain sentence that ends with a full stop.

- Write "A refund never exceeds its charge.", not an instruction such as "Check that refunds are capped" or a goal
  such as "Refunds are safe".
- Make it checkable and move it onto the mechanical verification ladder. A correct version of the code and a broken one
  must give different answers. Prefer clauses that a static type or abstract syntax tree (AST) check (Rung 1), sandboxed
  script (Rung 2), or property-based test (Rung 3) settles offline instead of model reading. Escalate critical `machine`
  invariants to codebase-owned deterministic simulation or formal specs (proposed Rungs 4–5) when risk demands it. If
  you cannot name an edit that breaks the clause, its keeper cannot plant one either, and it fails its exam.
- Eliminate arbitrary choice. When two implementations could both work—such as competing error shapes, module layouts,
  or clock lookups—pick one canonical rule so parallel agents never invent divergent patterns.
- Keep one idea per clause. Split "Retries stop after three attempts and back off" into two clauses.
- Replace vague words, such as appropriate, unnecessary or where possible, with the condition they stand for.
- Put an allowance in the sentence itself: "A default applies only when the input is absent, so a caller's 0 is
  kept." Never write an absolute rule that later prose contradicts.
- Keep a number that a tool enforces in that tool's configuration, and write "a declared maximum" in the sentence.
- Keep the sentence under 200 characters. Its id is its slug, cut at 64 characters, so make the first 64 count.
- Put reasons, examples and references under the heading, after the source line. Deeper headings belong to that
  prose.

## Write the source line

The first line under each heading says where the clause comes from.

| Source line                        | Use it when                                                   |
| ---------------------------------- | ------------------------------------------------------------- |
| `Stated by <who> on <YYYY-MM-DD>.` | A person decided the rule. Only a person may change it.       |
| `Derived from <evidence>.`         | You read it from docs, types or tests. Name that evidence.    |
| `Observed.`                        | The clause records what the code does today. Tenet writes it. |
| `Pack.`                            | A pack shipped the clause. Never write it by hand.            |

Ask before you reword a stated clause that someone else wrote.

## Choose what the contract governs

- `governs` is one glob or a list, relative to the contract's scope: the folder that holds its `.contracts/` folder.
  A leading `!` excludes.
- List the files the clauses talk about. Exclude fixtures, generated files and data trees, so the keeper reads only
  the code its clauses describe.
- Put the contract in the nearest folder that holds all of its governed code. A rule for the whole project goes in
  the root `.contracts/`.
- A file under a `.contracts/` folder is governed only when a glob names `.contracts` explicitly.
- Split a contract when its clauses govern different files. One contract per piece of code keeps each keeper's brief
  small.

The frontmatter holds `name` (equal to the folder name), `description` (one line on what the contract keeps true),
`governs`, and optionally `kind` (`function`, `machine`, `boundary` or `package`). Any other key is an error.

## Match the four piece kinds

Set `kind` to match how the governed code is factored so keepers pick the lowest-cost mechanical rung that settles its
clauses:

| Kind       | Scope                                                          | Preferred verification mechanism                                                           |
| ---------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `function` | Pure logic with declared inputs, no I/O, and no hidden state.  | Property-based tests and pure script checks over generated inputs.                         |
| `machine`  | Explicit state transitions taking clocks and effects as input. | Deterministic simulation with injected clocks and fault seeds, or formal specs (proposed). |
| `boundary` | Thin adapters that own network, disk, process, or env I/O.     | Thin boundary checks covering serialization, validation, and failure translation.          |
| `package`  | A folder with one declared public surface.                     | Static AST and dependency-boundary scripts enforcing exports and import direction.         |

The `tenet` binary runs sandboxed check scripts, which may wrap property loops or simulation harnesses, rather than
built-in formal-proof engines. When a file mixes pure decisions with I/O or ambient state, split the piece instead of
weakening the contract to fit a mixed module.

## Reword without changing the meaning

Treat a rewording as a change of policy until you show otherwise. Look for a behavior that the old sentence allows and
the new one forbids, and one the other way round.

"All retries share one ten-second deadline" became "Each attempt has a ten-second timeout". The new sentence allows
three attempts that take 24 seconds in all, so it is weaker. When either kind of behavior exists, a person decides
which sentence is right.

A cheaper check can show a violation without proving the clause. If an import scan finds a provider import outside
its adapter, the clause is broken. If the scan finds none, dynamic loading can still break it.

## Check the result

1. Run `tenet`. A contract that does not load makes it exit 3 with the file, the line and the problem.
2. Run `tenet scan <path>` for the contract's folder. A changed clause leaves its receipt entry stale, so the clause
   is unverified until its keeper sits the exam again.
3. Run `tenet check <name>` and read each violated clause before you change code or the sentence.

Never edit `assets/receipt.json` or anything under `assets/cases/` by hand.
