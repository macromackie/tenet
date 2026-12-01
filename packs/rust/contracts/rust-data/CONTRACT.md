---
name: rust-data
description: Rust code models outcomes as enums, owns stored data in store modules and treats ids as opaque.
governs:
  - "**/*.rs"
---

# Data

Data has one owner and one shape. Outcomes are enums, stored data is reached only through its store module, and ids are
opaque values that code passes along and never takes apart.

## Code never turns an error or incomplete coverage into a zero value or an empty success.

Pack.

A zero or an empty list that stands for a failure looks like a real answer, so the failure is never seen.

## Untrusted input is validated at its entry point, and code behind that point uses the validated domain type.

Pack.

Validating once, at the edge, means the rest of the code cannot meet an invalid value. The domain type records that the
check happened.

## SQL statement text appears only in a store module, a file or folder named `store`.

Pack.

Keeping SQL in store modules gives each table one place that knows its columns, and one place to look when a query is
slow.

Check: `node {assets}/checks/sql-outside-store.mjs {scope}`

## A SQL statement is one whole literal whose values are bound parameters, never built with `format!` or `push_str`.

Pack.

A statement built from text is open to injection and defeats the prepared statement cache. Bind every value as a
parameter.

Check: `node {assets}/checks/sql-built-by-text.mjs {scope}`

## A store module never exposes its database client, and no function runs SQL text that its caller supplies.

Pack.

A client handed out, or SQL taken from a caller, lets any code run any query, and the store no longer owns its data.

## Each table, stored file and storage key is named only inside its owner's store module, and other code calls the store's functions.

Pack.

When only the store names a table or a key, a schema change touches one module.

## A new record gets a random UUID, and an id is derived only where a retry or rebuild must reproduce it.

Pack.

A random id reveals nothing and never collides across systems. A derived id is right only where the same input must give
the same id again.

## Code never splits an id, takes a substring of it, matches a pattern against it or checks its prefix to recover a part.

Pack.

Code that reads structure from an id breaks when the id format changes, and it ties unrelated code to that format. Carry
the parts as their own fields.
