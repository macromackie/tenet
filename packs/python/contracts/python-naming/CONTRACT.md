---
name: python-naming
description: Python names spell out words, mark booleans and measured values, and name collections in the plural.
governs:
  - "**/*.py"
---

# Naming

A name that spells out its words and says what kind of value it holds lets a reader skip the definition. These clauses
fix how booleans, collections, measures and functions are named.

## An owned boolean variable, parameter or field starts with a predicate or option prefix such as `is_`, `has_`, `can_` or `include_`.

Pack.

`if active` could test a flag, a list or a count; `if is_active` cannot. A name is boolean when it is annotated `bool`
or assigned `True` or `False`.

Check: `node {assets}/checks/boolean-names.mjs {scope}`

## A function that returns `bool` is named with a predicate prefix such as `is_`, `has_`, `can_` or `should_`.

Pack.

A predicate name reads as a question at the call, so `if is_expired(token):` needs no comment.

Check: `node {assets}/checks/predicate-functions.mjs {scope}`

## A name that holds a `dict`, `set` or `frozenset` ends with a plural noun of what it holds.

Pack.

A plural name tells the reader to iterate or look up, and the noun says what they get. `users_by_id` beats `mapping`.
A dict written with its keys, `dict` called with keywords, and a bare `dict` or `dict[str, Any]` annotation hold a
record, not a collection, and are left out.

Check: `node {assets}/checks/collection-names.mjs {scope}`

## A numeric limit or duration, named with `timeout`, `limit` or `max`, ends with a unit such as `_ms` or `_bytes`.

Pack.

`timeout = 30` is seconds to one reader and milliseconds to the next. The unit in the name stops the mix-up at every
use. A name that ends in a status, a code or a factor, such as `TIMEOUT_EXIT_STATUS`, holds no limit or duration.

Check: `node {assets}/checks/unit-suffix.mjs {scope}`

## A function name starts with a verb from the declared verb list or a predicate prefix.

Pack.

A function does something, so its name starts with what it does. The check ships its verb list with the contract.

Check: `node {assets}/checks/function-verbs.mjs {scope}`

## A declared name holds no listed abbreviation such as `dir`, `ctx`, `err`, `msg`, `cfg` or `req` as one of its words.

Pack.

Abbreviations save a few keystrokes and cost every reader a lookup. Write `directory`, `context`, `error`, `message`,
`config` and `request`. A test parameter that asks pytest for one of its own fixtures, such as `tmp_path`, keeps
pytest's name.

Check: `node {assets}/checks/abbreviations.mjs {scope}`

## No declared variable, parameter or type parameter is a single character, and `_` is allowed only for an unread value.

Pack.

A single letter says nothing about what it holds. Even a loop index reads better as `row` or `attempt`.

Check: `node {assets}/checks/single-letter.mjs {scope}`

## A function name that reads a value starts with `read_`, not `get_`, `fetch_` or `load_`.

Pack.

One verb for reading makes every reader findable by one search, and avoids `get_` colliding with `dict.get` and
properties.

Check: `node {assets}/checks/read-prefix.mjs {scope}`

## A declaration never reuses a name that an enclosing scope or an earlier statement of the same block already binds.

Pack.

A shadowed name means two values under one name, and the reader must work out which one a line sees.
