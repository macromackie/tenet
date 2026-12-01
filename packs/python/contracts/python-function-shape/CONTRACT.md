---
name: python-function-shape
description: Python functions are short, shallow and take keyword-only parameters.
governs:
  - "**/*.py"
---

# Function shape

A function that fits on one screen, branches little and takes named inputs is one a reviewer can check. The checks read
every `def`, nested ones included, from its statements and their indentation.

## A function body holds at most 50 lines of code and at most 10 statements.

Pack.

A long body mixes several steps, so a reader cannot hold it at once and a test cannot reach each step alone. Lines count
when they hold code, nested functions included; statements count inside blocks but not inside a nested `def` or `class`,
which counts as one. A docstring counts as neither.

Check: `node {assets}/checks/body-size.mjs {scope}`

## A function has a cyclomatic complexity of at most 10 and nests blocks at most four deep.

Pack.

Every branch is a path a test must reach, and every level of nesting is one more condition a reader must hold.
Complexity is one plus each `if`, `elif`, `for`, `while`, `except`, `case`, `and` and `or`; blocks are `if`, `for`,
`while`, `try`, `with` and `match`. A nested function is measured alone.

Check: `node {assets}/checks/complexity.mjs {scope}`

## Every parameter of an owned function, other than `self` and `cls`, is keyword-only, declared after `*`.

Pack.

Keyword-only parameters make every call say what each value is, and let parameters be added or reordered without
breaking callers. A function whose signature is fixed elsewhere is not owned: dunder methods, `@override` methods,
property setters and a function whose header suppresses ruff's `too-many-positional-arguments` are exempt.

Check: `node {assets}/checks/keyword-only.mjs {scope}`

## A dataclass is declared with `kw_only=True` and no function declares `*args` or positional-only parameters.

Pack.

Positional construction of a dataclass breaks silently when a field is added or reordered. `*args` and `/` hide what a
function takes. `@override` methods and dunder methods are exempt, as their signatures are fixed elsewhere.

Check: `node {assets}/checks/positional-parameters.mjs {scope}`
