---
name: typescript-llm-requests
description: TypeScript code retries model requests within one budget and accepts only valid, complete responses.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Model requests

A model call is slow, costly and sometimes wrong. These clauses bound how often it is retried and decide what counts as
an answer, so a bad response never passes as a good one.

## A model request has a declared maximum number of attempts and one deadline shared by its attempts, and retries are disabled in the provider client.

Pack.

Without a shared deadline, retries multiply the wait, and a provider client that also retries multiplies the attempts.
One budget in one place states the cost.

## Code retries only transient model failures, and never retries, resamples or switches model to obtain a different answer.

Pack.

Retrying until the answer looks right is sampling for the answer you want. Retry only failures that a second try can
fix, such as a timeout.

## A response to several questions is accepted or rejected as a whole, with exactly the requested identifiers answered.

Pack.

A batch answer with missing or extra identifiers is ambiguous about which answers are real. Reject it whole.

## Each structured field of a model response is checked against its declared type, allowed values and range before use.

Pack.

A model returns text that only looks like data. Decode every field against its type, its allowed values and its range
before code acts on it.
