---
name: typescript-services
description: TypeScript services keep job state, events, retries and revisions safe under concurrency.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Services

A service is correct only if it stays correct under retries and concurrent writers. Model stateful workflows as explicit
state machines that can be exercised with deterministic simulation, and capture critical transition invariants in formal
specs (TLA+, Quint, or Lean) when races or recovery matter. These clauses keep job state, idempotency, revisions, events
and side effects safe when two requests race or one is sent twice.

## A job's state is read only from its status field, and each transition is a conditional update within the declared transitions.

Pack.

Deriving state from other fields gives two answers when they disagree. A conditional update moves the status only along
a declared edge, so two workers cannot both win.

## An update names the revision it replaces and is applied in one atomic conditional write, and a stale revision yields a distinct conflict outcome.

Pack.

Without a revision, the last writer silently wins and an edit is lost. A conditional write turns the race into a
conflict the caller can handle.

## A record and the children it owns are saved in one transaction at one expected revision, and a rejected edit leaves them unchanged.

Pack.

Saving a record and its children separately leaves a half-saved state when the second write fails.

## Events record occurrences only and never change business state, and event payloads exclude credentials and user content.

Pack.

An event that changes state is a hidden command. Events with secrets or user content spread them to every consumer.

## Code never calls an external system inside a database transaction, and emits best-effort effects only after the commit.

Pack.

A remote call inside a transaction holds locks while it waits, and the transaction can roll back after the call took
effect.

## A required external effect is recorded as an outbox row in the same transaction as the state change and delivered by a dispatcher.

Pack.

An effect sent after commit is lost when the process dies in between. An outbox row commits with the change, and a
dispatcher delivers it.
