---
name: rust-constants-and-values
description: Rust code names each number, closed set and HTTP status code once.
governs:
  - "**/*.rs"
---

# Constants and values

A value that means something gets one name, declared once. A reader then sees what a number means, and a change happens
in one place.

## Code names an HTTP status code through `StatusCode` constants, never as a numeric literal.

Pack.

`StatusCode::NOT_FOUND` says what `404` only implies, and a typo in a constant name does not compile.

Check: `node {assets}/checks/status-literals.mjs {scope}`

## A closed set of values is declared once as an `enum`, and code matches on its variants, never on repeated literal values.

Pack.

When the same strings or numbers stand for a set of states, a typo is a new state. An `enum` makes the set closed and
lets the compiler check every `match`.

## A number other than -1, 0 and 1 appears only as the whole value of a named `const` or `static`, a discriminant or an index.

Pack.

A bare number hides what it measures and why it has that value. Name it once, as a `const` or `static`, and use the
name. A number in a type, such as the length in `[&str; 3]` or `::<4>`, and the whole value of a struct field, as in
`width: 100`, are named by their place.

Check: `node {assets}/checks/magic-numbers.mjs {scope}`
