---
name: python-data
description: Python code models outcomes as unions, owns stored data in store modules and treats ids as opaque.
governs:
  - "**/*.py"
---

# Data

Stored data outlives the code that wrote it. These clauses keep outcomes typed, keep SQL and storage names in the
modules that own them, and keep ids opaque.

## A result type is a union of distinct models or an enum when independent optional fields or booleans would allow contradictory states.

Pack.

A result with `ok: bool` and `error: str | None` can say both or neither. A union of `Success` and `Failure` models
makes the contradiction impossible to build.

## Code never turns an error or incomplete coverage into a zero value or an empty success.

Pack.

Returning `0` or `[]` when a lookup failed tells the caller that nothing exists. Raise, or return a failure the caller
must handle.

## Untrusted input is validated at its entry point, and code behind that point uses the validated domain type.

Pack.

Validating in one place means every later function can trust its input. Raw dictionaries passed inward make every
function check again, or forget to.

## SQL statement text appears only in a store module, a file or folder named `store`.

Pack.

Tables are an implementation detail of the store that owns them. Migrations and tests are exempt, since they own the
schema and its fixtures.

Check: `node {assets}/checks/sql-location.mjs {scope}`

## A SQL statement is one whole literal whose values are bound parameters, never built by f-string, `%` or `.format`.

Pack.

Text built from values is an injection risk and cannot be read or searched as a statement. Bind every value as a
parameter.

Check: `node {assets}/checks/sql-building.mjs {scope}`

## Each table, stored file and storage key is named only inside its owner's store module, and other code calls the store's functions.

Pack.

A table name repeated in two modules is a second owner. Renaming or reshaping the table then needs a search across the
codebase instead of one module.

## A new record gets a random UUID, and an id is derived only where a retry or rebuild must reproduce it.

Pack.

Random ids never collide across shards and leak nothing. A derived id is right only where the same input must give the
same id, such as an idempotent import.

## Code never splits an id, takes a substring of it, matches a pattern against it or checks its prefix to recover a part.

Pack.

An id that encodes a type or an owner becomes a format every reader depends on. Store the part as its own field.
