---
name: rust-naming
description: Rust names spell out words, mark booleans and measured values, and name collections in the plural.
governs:
  - "**/*.rs"
---

# Naming

Names spell out words and say what a value is: a predicate for a boolean, a unit for a measured number, a plural for a
collection. A reader then knows the type and meaning of a name without looking it up.

## A boolean field, binding or parameter starts with a predicate or option prefix such as `is_`, `has_`, `can_` or `include_`.

Pack.

`is_ready` reads as a question with a yes or no answer, so a condition reads as a sentence. A binding that starts
with `_`, such as `let _added: bool = names.insert(name);`, is never read and is left out.

Check: `node {assets}/checks/bool-names.mjs {scope}`

## A function that returns `bool` is named with a predicate prefix such as `is_`, `has_`, `can_` or `should_`.

Pack.

A predicate name tells the caller that the function only answers a question and changes nothing.

Check: `node {assets}/checks/bool-functions.mjs {scope}`

## A name that holds a `HashMap`, `BTreeMap`, `HashSet` or `BTreeSet` ends with a plural noun of what it holds.

Pack.

A plural name says the value holds many, and the noun says of what, such as `prices_by_sku`.

Check: `node {assets}/checks/collection-names.mjs {scope}`

## A numeric limit or duration, named with `timeout`, `limit` or `max`, ends with a unit such as `_ms`, unless its type is `Duration`.

Pack.

`timeout` alone does not say seconds or milliseconds, and a wrong guess is off by a factor of a thousand. A `Duration`
carries its unit.

Check: `node {assets}/checks/unit-names.mjs {scope}`

## A function name starts with a verb from the declared verb list, a predicate prefix, `new`, `into`, `from` or `as`.

Pack.

A verb says what a function does. A fixed list keeps the same action named the same way across the code.

Check: `node {assets}/checks/function-verbs.mjs {scope}`

## A declared name holds no listed abbreviation such as `dir`, `ctx`, `err`, `msg`, `cfg` or `req` as one of its words.

Pack.

Abbreviations save a few letters and cost every reader a guess. Write the word.

Check: `node {assets}/checks/abbreviations.mjs {scope}`

## No declared variable or parameter is a single character, single-letter generic type parameters are allowed, and `_` is only for unread values.

Pack.

A single letter says nothing about the runtime value it holds. Single-letter generic type parameters such as `T`, `K`,
`V` and `E` are idiomatic in Rust, and `_` marks a value that is never read.

Check: `node {assets}/checks/single-letters.mjs {scope}`

## A function name that reads a value starts with `read_`, not `get_`, `fetch_` or `load_`.

Pack.

One verb for reading makes the code easy to search, and `get`, `fetch` and `load` each suggest a different cost.

Check: `node {assets}/checks/read-verb.mjs {scope}`
