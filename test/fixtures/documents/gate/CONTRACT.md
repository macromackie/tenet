---
name: gate
description: The exam a keeper must pass on a clause before its verdict on that clause counts.
governs:
  - worker/gate/**
  - worker/cases/**
kind: function
---

# The gate

There is one gate, and it examines the keeper. It does not care how the keeper decides, so one exam covers a script and
a model reading alike. This is what forces clauses to be specific: a vague sentence cannot tell a good version from a
broken one, so its keeper fails.

```ts
/** Decides clauses of one contract on one tree. A script decider and a reading decider both have this shape. */
type Decide = (input: {
  contract: Contract;
  clauses: readonly string[];
  tree: Tree;
}) => Promise<readonly Decision[]>;
type Decision = {
  clause: string;
  state: 'holds' | 'violated' | 'unverified';
  findings: readonly Finding[];
  why: string;
};
/** The project as it is, or a case applied to a copy of it. */
type Tree = { root: string; case?: Case };
```

## A keeper's verdict on a clause counts only after the keeper passes an exam on that clause.

Derived from the rebuild plan.

## An exam has at least one case that must hold, one bug that must be violated and one equivalent rewrite that must hold.

Derived from the rebuild plan.

The case that must hold is of kind `good` or `fix`. For a clause that is violated on today's code, the code as it is
is the `bug` case and a `fix` case shows the repair. An exam with a missing kind is not run, and the clause stays
`unverified` with reason `not_examined`.

The examiner is asked for two sorts of rewrite when the governed code allows both. One reshapes code in place. The
other moves code or reaches the same value another way: a helper pulled into a new governed file and imported, a value
taken from an argument that always equals the field read today, or a call replaced by its body. A check tied to the
shape of today's code fails the second sort. The gate still needs only one rewrite to run an exam.

## The examiner model is never the keeper's model.

Derived from the rebuild plan.

A keeper never grades itself. The gate refuses to run when the two model ids are equal. Cases that ship with a pack
were written when the pack was built, and need no examiner at sync time.

## A clause decided by reading is examined three times on every case and must give the expected answer each time.

Derived from the rebuild plan.

A script is run once per case. The receipt keeps every answer in `got`.

## A check is listed in the receipt only if it gives `holds` on every case that must hold.

Derived from the rebuild plan.

A check that fails on correct code or on an equivalent rewrite is a false alarm. The gate drops it and tells the keeper
which case it failed, so the keeper can repair it when it next sharpens.

## A clause is settled by script only when its listed checks alone give the expected answer on every case.

Derived from the rebuild plan.

Otherwise the gate examines the keeper's reading, with the listed checks run first. If the reading passes, the clause is
settled by reading. If neither passes, `settled_by` is `none`.

## A rewrite case must pass the fixed suite when one is configured.

Derived from the rebuild plan.

A rewrite that breaks the project's own tests is not equivalent, so the gate rejects the case and asks the examiner for
another. The gate also rejects a `bug` case whose edits leave the file unchanged.

## A clause whose keeper fails the exam stays `unverified`, and the receipt names the first case it failed.

Derived from the rebuild plan.

The next `tenet scan` tells the keeper that case as feedback, with its kind and the answers given, before it sharpens
the clause and the clause sits the exam again.

## The gate applies a case to a copy of the project and never changes the project itself.

Derived from the rebuild plan.

Edits use exact, unique matching with the rules in [contract format](../contract-format/CONTRACT.md). An edit that does
not apply marks the case stale and voids the exam for that clause.

## The share of bug cases answered `violated` is the catch rate.

Derived from the rebuild plan.

It is computed from receipts alone: across every current exam, the number of `bug` cases whose answers are all
`violated`, divided by the number of `bug` cases. The script share is the number of clauses with `settled_by: script`
divided by the number of clauses.
