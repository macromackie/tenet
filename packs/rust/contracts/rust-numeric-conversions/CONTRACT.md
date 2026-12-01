---
name: rust-numeric-conversions
description: Rust numbers convert with `From` and `TryFrom`, and arithmetic is checked.
governs:
  - "**/*.rs"
---

# Numeric conversions

A numeric conversion that cannot fail is written with `From`, and one that can is written with `TryFrom`. An overflow is
then an error the code handles, not a silent wrap or a panic.

## Code never converts between numeric types with `as`, such as `len as u64`, and uses `From` or `TryFrom` instead.

Pack.

`as` truncates, wraps or rounds without a word, such as `300 as u8` giving 44. `u64::from` cannot lose a value, and
`u8::try_from` returns an error when it would.

Check: `node {assets}/checks/no-as-conversion.mjs {scope}`

## Integer arithmetic that can overflow uses `checked_*` methods rather than an operator.

Pack.

An operator panics on overflow in a debug build and wraps in a release build. `checked_add` returns `None` instead, so
the code must decide what an overflow means.

## A limit, count or size is declared in the type its consumers take, and is not converted at each use.

Pack.

A limit declared in the wrong type needs a conversion at every use, and each one is a place to get wrong. Declare it in
the type that the code using it takes.
