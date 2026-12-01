---
name: python-types-and-inputs
description: Python code trusts non-optional annotations and leaves caller-owned inputs unchanged.
governs:
  - "**/*.py"
---

# Types and inputs

An annotation is a promise that callers rely on, and an argument belongs to the caller. These clauses keep code from
second-guessing its own types and from changing what it was given.

## A function whose documentation promises to leave an input unchanged leaves that input and its contents unchanged on success and on error.

Pack.

A caller that reads such a promise keeps using the input. A change to it, even on the error path, corrupts state the
caller still holds.

## A fallback is used only when an input is absent, so zero, false and empty values that a caller passes are kept.

Pack.

`limit or 100` turns an explicit `0` into `100`. Test `is None` when absence is what the fallback is for.

## A value whose annotation excludes `None` is never checked against `None` and never given a `None`-only fallback.

Pack.

A check the type rules out says the annotation cannot be trusted, and hides the real bug at the call that broke it. Fix
the annotation or the caller.
