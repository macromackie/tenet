---
name: rust-services
description: Rust services keep job state, events, retries and revisions safe under concurrency.
governs:
  - "**/*.rs"
---

# Services

A service keeps its state correct when requests race, retry and fail halfway. Model stateful workflows as explicit state
machines that can be exercised with deterministic simulation, and capture critical transition invariants in formal specs
(TLA+, Quint, or Lean) when races or recovery matter. Every change is conditional on what it replaces, every retry is
safe, and every effect outside the database is delivered once. These clauses are settled by reading.

## Terminal job statuses are final, and a job completes only on the verdict of its current attempt.

Pack.

A job that leaves a final state, or completes on the verdict of a stale attempt, reports a result that is not true.

## A mutation that a client may retry accepts a caller-generated idempotency key and commits its receipt in the same transaction as the mutation.

Pack.

A receipt written in the same transaction as the change lets a retry return the first result instead of doing the work
twice.

## An update names the revision it replaces and is applied in one atomic conditional write, and a stale revision yields a distinct conflict outcome.

Pack.

Without a revision, two editors overwrite each other's work and neither one knows.

## A record and the children it owns are saved in one transaction at one expected revision, and a rejected edit leaves them unchanged.

Pack.

Saving parts separately can leave a record whose children belong to another version of it.

## A stored event is never edited, and consumers deduplicate events by event identity.

Pack.

Events are a history that other code replays, so an edit rewrites what happened. Consumers see an event twice after a
retry, so they deduplicate.

## Events record occurrences only and never change business state, and event payloads exclude credentials and user content.

Pack.

When an event changes state, replaying it changes state again. Payloads are stored and copied widely, so they leave out
secrets and user content.

## Code never calls an external system inside a database transaction, and emits best-effort effects only after the commit.

Pack.

A slow external call holds locks for its whole duration, and a rollback cannot undo what it did.

## A required external effect is recorded as an outbox row in the same transaction as the state change and delivered by a dispatcher.

Pack.

An outbox row commits with the change, so the effect is never lost and never sent for a change that rolled back.
