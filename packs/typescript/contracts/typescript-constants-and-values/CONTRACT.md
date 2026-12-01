---
name: typescript-constants-and-values
description: TypeScript values are named once, so closed sets, HTTP codes and numbers each have one declaration.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Constants and values

A value that means something gets a name, and a set of values gets one declaration. These clauses keep HTTP codes,
methods, closed sets and numbers named once, so a search finds every use and a change happens in one place. Test files,
named `*.test.*` or `*.spec.*` or placed under a `test` or `tests` folder, are left out of the checks.

## Code names an HTTP status code through a declared closed set, never as a numeric literal such as `status: 404` or `.status(404)`.

Pack.

`404` says nothing to a reader who has not memorized the table, and a typo such as `403` for `404` looks just as right.
Compare and send statuses through one declared set such as `HttpStatus.NotFound`. A file named `http-status.*` that
declares the set is left out.

Check: `node {assets}/checks/http-status-literals.mjs {scope}`

## Code never tests membership with a collection written at the test, such as `[A, B].includes(state)` or `new Set([A, B]).has(state)`.

Pack.

A list written at the test is a closed set with no name, and the next test of the same set repeats it and drifts.
Declare the set once as a named constant and test membership against it.

Check: `node {assets}/checks/inline-membership.mjs {scope}`

## A closed set of values is declared once as an enum or constant object, and code compares by member, never by repeating a literal.

Pack.

Repeated literals are a closed set that the compiler cannot see. One declaration lets the compiler catch a misspelled
member and lets a search find every use.

## Validation schemas and lookup tables derive their values from the closed set declaration instead of repeating them.

Pack.

A schema or table that repeats the members falls out of step the day a member is added. Build it from the declaration,
such as `Object.values(Tone)`.

## Code compares HTTP methods through a declared closed set, never by a literal such as `'POST'`.

Pack.

`'POST'` and `'post'` are both easy to write, and only one of them matches. Compare methods through one declared set,
such as `HttpMethod.Post`. A file named `http-method.*` that declares the set is left out.

Check: `node {assets}/checks/http-method-literals.mjs {scope}`

## A module-level constant whose value is a number or string written in source is named in SCREAMING_SNAKE_CASE.

Pack.

SCREAMING_SNAKE_CASE marks a fixed value written in source, so a reader can tell it from a computed one at a glance.

Check: `node {assets}/checks/constant-names.mjs {scope}`

## A number other than -1, 0 and 1 appears only as the whole value of a named constant, enum member, index, type or object property.

Pack.

A bare number in an expression hides its meaning and its unit, and the same number in two places drifts. Give it a name.
Indexes such as `items[2]`, type positions, enum members and property values written in an object literal are allowed.

Check: `node {assets}/checks/magic-numbers.mjs {scope}`

## A derived constant is built from other constants' names, never from arithmetic on bare numbers.

Pack.

`60 * 60 * 1000` makes a reader redo the arithmetic and hides what each factor means. Build the value from named parts,
such as `MINUTES_PER_HOUR * MS_PER_MINUTE`.

Check: `node {assets}/checks/derived-constants.mjs {scope}`
