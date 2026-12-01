---
name: python-llm-requests
description: Python code retries model requests within one budget and accepts only valid, complete responses.
governs:
  - "**/*.py"
---

# Model requests

A model call is slow, costly and wrong in new ways. These clauses bound how often a request is tried, and accept a
response only when it is complete and valid.

## A model request has a declared maximum number of attempts and one deadline shared by its attempts, and retries are disabled in the provider client.

Pack.

Provider clients retry on their own, so a loop around them multiplies attempts without anyone choosing the number. One
deadline across attempts keeps a slow provider from holding a request for minutes.

## Code retries only transient model failures, and never retries, resamples or switches model to obtain a different answer.

Pack.

Retrying until the answer looks right turns an evaluation into a search for a pleasing result. A timeout or rate limit
is transient; an answer you dislike is not.

## A response to several questions is accepted or rejected as a whole, with exactly the requested identifiers answered.

Pack.

Accepting a partial batch hides which questions were skipped, and an extra identifier means the model answered something
it was not asked.

## Each structured field of a model response is checked against its declared type, allowed values and range before use.

Pack.

A model will return a score of 11 on a scale of 10, or a label that is not in the list. Validate the response with a
model before any field is used.
