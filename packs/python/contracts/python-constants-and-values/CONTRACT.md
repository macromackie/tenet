---
name: python-constants-and-values
description: Python values are named once, as constants, enums and HTTP status names.
governs:
  - "**/*.py"
---

# Constants and values

A value written once has one place to change. These clauses keep numbers, status codes and closed sets of values named,
so a reader sees what a value means and a change reaches every use.

## Code names an HTTP status code through `http.HTTPStatus` or `fastapi.status`, never as a numeric literal such as `status_code=404`.

Pack.

`HTTPStatus.CONFLICT` says what the response means, and a typo in a name fails at import while a typo in a number ships.
Test files are exempt, since they assert the wire value.

Check: `node {assets}/checks/http-status.mjs {scope}`

## Code never tests membership with a collection written at the test, such as `state in (A, B)`, and uses a module-level `frozenset` instead.

Pack.

A set written at the test is rebuilt on every call and repeated wherever the same question is asked. A named `frozenset`
gives the set a meaning and one definition.

Check: `node {assets}/checks/inline-membership.mjs {scope}`

## A closed set of values is declared once as an `Enum` or `StrEnum`, and code compares by member, never by repeating a literal value.

Pack.

Repeating `"active"` across modules lets one copy drift and makes every spelling a valid value. An enum makes the set
explicit and a typo an error.

## A module-level constant whose value is a number or string written in source is named in SCREAMING_SNAKE_CASE.

Pack.

The case tells a reader the name never changes, so they need not look for other assignments. `__all__`, `__version__`
and other dunder names are exempt.

Check: `node {assets}/checks/constant-names.mjs {scope}`

## A number other than -1, 0 and 1 appears only as the whole value of a named constant, a keyword default or argument, a dict entry or a subscript.

Pack.

A bare `86400` makes the reader work out what it means and whether two copies must change together. Name it
`SECONDS_PER_DAY` once. A keyword names the number it is given, as `timeout=10` or `"retries": 3` does. Test files are
exempt.

Check: `node {assets}/checks/magic-numbers.mjs {scope}`
