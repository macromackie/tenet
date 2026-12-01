---
name: rust-error-handling
description: Rust errors are typed enums that propagate with context and never unwrap in production code.
governs:
  - "**/*.rs"
---

# Error handling

Errors are values with types. They carry context up to the caller that can act on them, and production code never panics
on an error it could return.

## Production code never calls `unwrap` or `expect`, and never leaves `dbg!` behind.

Pack.

A panic in production takes the whole thread or process down with a message the user cannot act on. Return the error.
Test code may panic: files under `tests/`, `benches/` and `examples/`, and items marked `#[test]` or `#[cfg(test)]`.

Check: `node {assets}/checks/no-unwrap.mjs {scope}`

## A public function of a library crate returns a typed error, never a `String`, a `&str` or a `Box<dyn Error>`.

Pack.

A string or a boxed error gives the caller nothing to match on. A typed enum names every failure the caller may want to
handle.

Check: `node {assets}/checks/typed-library-errors.mjs {scope}`

## Code never recovers a type from an error or `dyn Any` value with `downcast_ref`, `downcast_mut`, `downcast` or `is`.

Pack.

Downcasting couples the caller to a concrete type that the error's signature does not promise, and it fails silently
when that type changes. Match on a typed error instead.

Check: `node {assets}/checks/no-downcast.mjs {scope}`

## Error types derive `std::error::Error` and never implement it by hand.

Pack.

A derive keeps `Display` and `source` consistent across every error type, and it is less code to read. Use one derive
macro, such as `thiserror`, across the codebase.

Check: `node {assets}/checks/no-manual-error-impl.mjs {scope}`

## An unused value is discarded only with a typed wildcard such as `let _: T =`, never with `let _ =`.

Pack.

A dropped value is often a dropped error. The type in `let _: T =` shows what is thrown away, so a change to the type is
seen.

Check: `node {assets}/checks/typed-discard.mjs {scope}`

## A binary's `main` function only parses arguments, builds dependencies, calls library code and maps the result to an exit status.

Pack.

A thin `main` keeps the program's logic in library code that tests can call. `main` only wires it up and turns the result
into an exit status.

## Mutually exclusive states are an `enum`, not several `Option` fields or boolean flags.

Pack.

Several `Option` fields or flags allow states that cannot happen. An enum names each state and the data it carries.
