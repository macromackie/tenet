---
name: clause-state
description: How Tenet decides whether each clause holds, is violated or is unverified, and when a verdict is reused.
governs:
  - crates/tenet-engine/**
  - worker/jobs/**
kind: machine
---

# Clause state

`tenet check` gives every clause it considers one state. Scripts run first. A keeper is asked only where a script
cannot settle the clause. The rules below are the whole decision, in order.

## Every clause has exactly one state: `holds`, `violated` or `unverified`.

Derived from the rebuild plan.

`unverified` means Tenet does not know, and says so. It always carries one reason:

| Reason             | Meaning                                                                                            |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| `not_examined`     | The clause has no exam yet. Run `tenet scan`.                                                      |
| `exam_failed`      | The keeper failed the exam on this clause.                                                         |
| `receipt_stale`    | The clause, a check file or the cases changed after the exam.                                      |
| `no_model`         | The clause needs reading and no model key is set.                                                  |
| `budget`           | The run's budget was spent, or what was left could not cover this clause.                          |
| `check_error`      | A check ended with something other than exit 0 or 1, hit a limit, or its keeper found it at fault. |
| `keeper_error`     | The keeper could not finish, for example after a provider failure.                                 |
| `disagreement`     | The keeper reported a violation and the second reader did not confirm it.                          |
| `behavior_changed` | An observed clause failed. A question asks whether the change was intended.                        |

## A clause whose receipt entry is missing or not current is `unverified`.

Derived from the rebuild plan.

No check runs and no model is called for it. The reason is `not_examined`, `exam_failed` or `receipt_stale`, and the
next command is `tenet scan`.

## A failing check makes its clause `violated`, unless its keeper finds the check at fault.

Derived from the rebuild plan and the first runs of the Catch track.

The [gate](../gate/CONTRACT.md) lists a check in the receipt only after it passed on every case that must hold. When a
model key is set and budget remains, the keeper is woken to explain the failure. A keeper that finds the check itself at
fault makes the clause `unverified` with reason `check_error`, and the report shows its sentence. A keeper never turns a
failing check into `holds`, and a keeper that cannot tell says `violated`. Without a model or a budget, the clause is
`violated` and the finding carries the tail of the check's output. `tenet scan` repairs a check that ended with an
error or that its keeper found at fault, so the next command for `check_error` is `tenet scan`.

The first runs showed why. A check can pass every case of its exam and still be tied to the shape of the code: a
stand-in object, a list of today's imports. A later change that keeps the sentence then makes the check exit 1.

## A clause settled by script holds when all its checks pass, and no model is called.

Stated by @macromackie on 2026-11-30.

This is how a keeper makes itself fast. The cost of a check falls as more clauses are settled by script.

## A clause settled by reading is decided by its keeper, and a violation it reports counts only after the second reader confirms it.

Derived from the rebuild plan.

The keeper is given the diff of its governed files against the base, and may read any file. If it says `holds`, the
clause holds. If it says `violated`, the examiner model reads the same evidence as the second reader. A confirmed
violation is `violated`. An unconfirmed one is `unverified` with reason `disagreement`, and raises a `disagreement`
question.

## A failing observed clause is `unverified` and raises a question, and it is never `violated`.

Derived from the rebuild plan.

Observed clauses record what the code does today, so a failure may be a fix. The reason is `behavior_changed` and the
question kind is `behavior_change`. A failing derived clause is `violated` when a check fails or the second reader
confirms it, and otherwise raises a `failing_derived` question.

## Without a model key, a clause that needs reading is `unverified` and every other clause still gets its verdict.

Derived from the rebuild plan.

There is no offline flag and no setup command. A model key is present when `OPENROUTER_API_KEY` is set.

## `tenet check` considers only contracts whose governed files or own files changed, unless `--all` is given.

Derived from the rebuild plan.

- The base is the merge base of `HEAD` and the default branch. In a GitHub pull request run it is the pull request's
  base commit. Changes are the diff from the base to the working tree, plus untracked files that git does not ignore.
- A contract is considered when a changed path matches its `governs`, or lies in its own folder.
- A path argument narrows the set to contracts that govern a file under that path. A contract name selects that
  contract.
- With `--all`, with no git repository, or when no base can be found, every contract is considered.
- Contracts are reported in order of scope depth, then scope path, then name. Clauses keep document order.

## A verdict is reused only while the clause, its receipt entry, its governed files and the deciding model are unchanged.

Derived from the rebuild plan.

The cache key is the BLAKE3 hash of the clause's sentence hash, the canonical JSON of its receipt entry, the hash of the
contract's governed files, and, for a reading, the keeper and examiner model ids. A line of `verdicts.jsonl` is
`{"key", "contract", "clause", "state", "reason", "by", "findings"}`. Only `holds` and `violated` are cached. A cached
verdict is reported with the same findings and costs nothing.

## Stated clauses outrank pack clauses, which outrank derived clauses, which outrank observed ones.

Derived from the rebuild plan.

When two keepers disagree about one change, the higher source stands and Tenet raises a question about the lower one.
Tenet may rewrite or drop an observed clause, may change a derived clause with approval in the pull request, and never
changes a stated clause.
