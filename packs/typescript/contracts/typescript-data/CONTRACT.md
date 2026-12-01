---
name: typescript-data
description: TypeScript code models outcomes as unions, owns stored data in store modules and treats ids as opaque.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Data

Data is shaped once and owned in one place. These clauses keep outcomes as unions, input validated at the edge, SQL
inside store modules, and identifiers opaque.

## A result type is a discriminated union when independent optional fields or booleans would allow contradictory states.

Pack.

Two optional fields allow a state with both or neither, which the code then has to guess about. A union with a tag
allows only the states that exist.

## Code never turns an error or incomplete coverage into a zero value or an empty success.

Pack.

A zero or an empty list from a failure looks like a real answer, and the error is never seen. Return or raise the
failure.

## Untrusted input is validated at its entry point, and code behind that point uses the validated domain type.

Pack.

Validation spread through the code is validation forgotten somewhere. Parse at the edge into a domain type, and let the
compiler carry the guarantee inward.

## SQL statement text appears only in a store module, a file or folder named `store`.

Pack.

SQL spread through the code couples every module to the schema. A store module owns the tables and offers functions, so
a schema change touches one folder.

Check: `node {assets}/checks/sql-outside-store.mjs {scope}`

## A SQL statement is one whole literal whose values are bound parameters, never built by interpolation or concatenation.

Pack.

Text built from values is how SQL injection happens. Write the statement as one literal with placeholders and pass the
values separately.

Check: `node {assets}/checks/sql-interpolation.mjs {scope}`

## A store module never exposes its database client, and no function runs SQL text that its caller supplies.

Pack.

A client handed out, or SQL accepted from a caller, lets any code run any query and defeats the store's ownership.

## Code never splits an id, takes a substring of it, matches a pattern against it or checks its prefix to recover a part.

Pack.

An id with structure invites code that depends on the structure, and the format can never change again. Store the parts
as fields.
