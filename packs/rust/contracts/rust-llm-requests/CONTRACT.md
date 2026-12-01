---
name: rust-llm-requests
description: Rust code retries model requests within one budget and accepts only valid, complete responses.
governs:
  - "**/*.rs"
---

# Model requests

A call to a language model can fail, stall or return text that only looks right. Code bounds the cost of retries and
accepts only a response that is valid and complete. These clauses are settled by reading.

## A model request has a declared maximum number of attempts and one deadline shared by its attempts, and retries are disabled in the provider client.

Pack.

Retries in two layers multiply, and a deadline per attempt lets one request run for as long as its retries allow. One
budget of attempts and time keeps the cost known.

## Code retries only transient model failures, and never retries, resamples or switches model to obtain a different answer.

Pack.

Retrying until the answer is the one you want is choosing the answer, not asking for it. Retry only a timeout, a rate
limit or a server error.

## A model response that is truncated, interrupted or fails validation counts as a failed attempt and never as an answer.

Pack.

A cut-off response can parse as a shorter valid one, and code would act on half an answer.

## A response to several questions is accepted or rejected as a whole, with exactly the requested identifiers answered.

Pack.

A partial answer silently drops questions, and an extra identifier means the model answered something else.

## Each structured field of a model response is checked against its declared type, allowed values and range before use.

Pack.

The model can return any text, so a field may be missing, of the wrong type or out of range. Check it like any other
untrusted input.
