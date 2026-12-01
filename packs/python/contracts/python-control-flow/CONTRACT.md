---
name: python-control-flow
description: Python branches use guards and `match`, avoid conditional expressions, and set control flow apart with blank lines.
governs:
  - "**/*.py"
---

# Control flow

Code that reads top to bottom, with each branch set apart and each exit taken early, is code a reviewer can follow. These
clauses keep branches flat, explicit and easy to scan. The checks read statements by their indentation.

## A control-flow statement, `return` or `raise` is set apart from its neighboring statements by a blank line, unless it starts or ends its block.

Pack.

A blank line marks where the flow can turn, so a reader finds every branch and exit at a glance. The statements are
`if`, `for`, `while`, `match`, `try`, `return` and `raise`; a comment directly above one belongs to it.

Check: `node {assets}/checks/blank-lines.mjs {scope}`

## Code never uses a conditional expression such as `total if is_ready else 0`.

Pack.

A conditional expression hides a branch inside a line, where it is easy to misread and hard to cover. Write an `if`
statement, or name the choice as a function. A filter `if` in a comprehension is not a conditional expression.

Check: `node {assets}/checks/conditional-expression.mjs {scope}`

## An `if`/`elif` chain of equality tests on one value is written as a `match` statement.

Pack.

A `match` says once what is being compared, and each `case` reads as one value. The check flags an `if` and an `elif`
that compare the same expression with `==` against a literal or a dotted name, which `case` can match.

Check: `node {assets}/checks/equality-chain.mjs {scope}`

## A `match` on a declared closed set names every member and never ends with a `case _`.

Pack.

Naming every member lets a type checker report the one a new member leaves out. A `case _` catches it silently and runs
code written for something else.

## An `else` or `elif` never follows a branch whose last statement is `return`, `raise`, `break` or `continue`.

Pack.

When a branch leaves, the code after it runs only in the other case already. Dropping the `else` keeps the main path at
the outer indent.

Check: `node {assets}/checks/else-after-exit.mjs {scope}`

## An `if` with an `else` never negates its whole condition, and a loop body never ends with `continue`.

Pack.

`if not ready: ... else: ...` makes the reader undo the negation to read the `else`. Swap the branches. A `continue` at
the end of a loop body does nothing. The check reads a leading `not` and a single `!=` comparison as negations.

Check: `node {assets}/checks/negated-condition.mjs {scope}`

## Keys of a dictionary literal with string keys are written in ascending code point order.

Pack.

One order means a reader finds a key without scanning, and two edits that add keys meet in a predictable place. The
check reads dictionary displays whose keys are all plain string literals.

Check: `node {assets}/checks/dict-key-order.mjs {scope}`
