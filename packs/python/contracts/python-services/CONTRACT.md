---
name: python-services
description: Python services keep job state, events, retries and revisions safe under concurrency.
governs:
  - "**/*.py"
---

# Services

A service is retried, run in parallel and interrupted. Model stateful workflows as explicit state machines that can be
exercised with deterministic simulation, and capture critical transition invariants in formal specs (TLA+, Quint, or
Lean) when races or recovery matter. These clauses keep job states, writes and events correct when two requests or two
workers touch the same record.

## A job's state is read only from its status field, and each transition is a conditional update within the declared transitions.

Pack.

Inferring state from timestamps or other fields gives two answers when they disagree. A conditional update such as
`WHERE status = 'running'` makes two workers unable to both move the job.

## A mutation that a client may retry accepts a caller-generated idempotency key and commits its receipt in the same transaction as the mutation.

Pack.

A client that lost the response will retry. With the receipt stored in the same transaction, the retry finds it and the
mutation runs once.

## An update names the revision it replaces and is applied in one atomic conditional write, and a stale revision yields a distinct conflict outcome.

Pack.

Without a revision check, two editors who read the same record overwrite each other and the first edit is lost without a
trace.

## Code never calls an external system inside a database transaction, and emits best-effort effects only after the commit.

Pack.

A slow external call holds the transaction's locks, and an effect sent before a commit that then fails announces
something that never happened.

## A required external effect is recorded as an outbox row in the same transaction as the state change and delivered by a dispatcher.

Pack.

Sending after the commit loses the effect when the process dies in between. An outbox row commits with the change, and a
dispatcher retries it until it is delivered.
