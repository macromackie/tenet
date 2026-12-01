---
name: rust-control-flow
description: Rust branches use guards and name every variant of a declared enum, and control flow is set apart with blank lines.
governs:
  - "**/*.rs"
---

# Control flow

Branches read top to bottom when each case returns early and every variant of a closed set is named. Blank lines set the
branches apart from the work around them.

## A control-flow statement, `return` or `match` is set apart from its neighboring statements by one blank line, unless it starts or ends its block.

Pack.

A blank line before and after a branch or an early return makes the change of flow visible at a glance.

Check: `node {assets}/checks/blank-lines.mjs {scope}`

## A `match` on a declared closed set names every variant and never ends with a `_` arm.

Pack.

A `_` arm swallows a variant added later, so the compiler can no longer point to the code that must handle it.

## An `else` never follows a branch whose last statement is `return`, `break` or `continue`.

Pack.

After a `return`, `break` or `continue`, the `else` only adds a level of nesting. Write the rest of the code after the
`if`.

Check: `node {assets}/checks/else-after-leave.mjs {scope}`

## An `if` with an `else` block never negates its whole condition, and a loop body never ends with `continue`.

Pack.

A negated condition with an `else` makes the reader flip both branches in their head. Swap the branches. An `else if`
is left alone, since swapping it would reorder the chain. A trailing `continue` does nothing.

Check: `node {assets}/checks/branch-shape.mjs {scope}`

## The fields of a struct and the variants of an enum are declared in ascending code point order.

Pack.

A fixed order makes a field easy to find and a merge easy to resolve, and it ends arguments about where a new field
goes.

Check: `node {assets}/checks/sorted-members.mjs {scope}`
