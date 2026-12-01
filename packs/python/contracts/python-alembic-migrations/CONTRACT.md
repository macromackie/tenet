---
name: python-alembic-migrations
description: Alembic migrations keep one head, reverse their work and are safe to deploy against the previous release.
governs:
  - "**/alembic/versions/*.py"
  - "**/migrations/versions/*.py"
---

# Alembic migrations

A migration runs once against a live database while the previous release is still serving. These clauses keep the
revision history a single line, keep each revision reversible, and keep its locks short. The checks read the revision
files under `alembic/versions/` and `migrations/versions/`.

## An Alembic revision's `down_revision` equals the revision named on the `Revises:` line of its docstring.

Pack.

Alembic writes both when it generates a revision, and a hand edit that changes only one leaves readers and the tool
disagreeing about the order. A tuple of parents is written as a comma-separated list, and a first revision has an empty
`Revises:` line.

Check: `node {assets}/checks/revises-line.mjs {scope}`

## The revision files form exactly one head, and every revision with two parents is a merge revision.

Pack.

Two heads make `alembic upgrade head` fail, and which branch runs first is left to chance. Join them with `alembic
merge`, which writes a revision whose `upgrade()` and `downgrade()` do nothing.

Check: `node {assets}/checks/single-head.mjs {scope}`

## A `downgrade()` is empty only in a merge revision or with a comment that says why nothing is reversed.

Pack.

An empty `downgrade()` that says nothing looks like a forgotten step, and a rollback then leaves the schema half
changed. A body of only `pass`, `...` or a docstring counts as empty.

Check: `node {assets}/checks/empty-downgrade.mjs {scope}`

## A migration runner only upgrades, and never downgrades on its own.

Pack.

A downgrade drops columns and data, so a deploy script that downgrades after a failed check destroys what the new
release wrote. Downgrades are run by a person, by hand.

## A migration creates and drops an index on a populated table concurrently, with `postgresql_concurrently=True` or `CONCURRENTLY`.

Pack.

A plain `CREATE INDEX` blocks every write to the table until it finishes, which on a large table is an outage. A table
that the same revision creates or drops is empty, so its indexes are exempt. A concurrent index must run outside a
transaction, inside `op.get_context().autocommit_block()`.

Check: `node {assets}/checks/concurrent-index.mjs {scope}`

## A migration adds a `NOT NULL` column only with a server default.

Pack.

Adding a `NOT NULL` column without a default fails on a table that has rows, and the previous release, which does not
know the column, cannot insert. Add it with `server_default=`, or add it nullable, backfill it, and tighten it in a
later revision.

Check: `node {assets}/checks/not-null-column.mjs {scope}`

## A migration bounds its DDL lock wait with `lock_timeout`, and adds a foreign key or check constraint as `NOT VALID` before validating it.

Pack.

A DDL statement that waits for a lock queues every query behind it, so a slow reader turns a quick change into an
outage. `SET lock_timeout` makes it fail fast instead, and `NOT VALID` followed by `VALIDATE CONSTRAINT` checks existing
rows without holding the strong lock.

## A migration that rewrites data runs in bounded committed batches and converges when run twice.

Pack.

One `UPDATE` over a whole table holds its locks and its undo log until the end. Update a bounded number of rows per
statement, commit each batch, and select only rows that still need the change, so a rerun after a failure finishes the
work.

## A migration never drops, renames or narrows a column or table that the previous release still reads or writes.

Pack.

During a deploy the old release keeps running against the new schema, so removing what it uses breaks it before it is
replaced. Stop using the column in one release and remove it in a later one.
