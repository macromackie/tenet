---
name: typescript-control-flow
description: TypeScript branches and loops use guards, switches and for-of, and conditions test booleans.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Control flow

Branches and loops are where a reader loses track. These clauses keep them in a few plain forms: guard clauses,
switches, braces, `for...of` and conditions that test booleans.

## An `else if` chain of equality tests on one value is written as a `switch`.

Pack.

A chain of `===` tests on one value is a `switch` in disguise, and a `switch` shows the value once and lets the compiler
check that every case is handled.

Check: `node {assets}/checks/else-if-chains.mjs {scope}`

## A branch on a declared closed set names every member in a case and never ends with a `default` case.

Pack.

A `default` hides a member added later, so the compiler cannot point at the branch that now needs it. Name every member,
and let the compiler check that the switch is exhaustive.

## An `else` never follows a branch whose last statement is `return`, `throw`, `break` or `continue`.

Pack.

After `return`, `throw`, `break` or `continue` the `else` adds one level of nesting and nothing else. Write the rest of
the code after the `if`.

Check: `node {assets}/checks/else-after-exit.mjs {scope}`

## Every `if`, `else` and loop body is written in braces.

Pack.

A body without braces gains a second line that looks guarded but is not. Braces make the body's extent visible.

Check: `node {assets}/checks/braceless-bodies.mjs {scope}`

## An `if` with an `else` block never negates its whole condition.

Pack.

`if (!isReady) { a } else { b }` makes a reader negate twice. Swap the blocks and test the positive condition.

Check: `node {assets}/checks/negated-if-else.mjs {scope}`

## A loop body never ends with `continue`, and an `if` is never the only statement of an `else` block.

Pack.

A trailing `continue` does nothing, and a lone `if` in an `else` is an `else if` written the long way. Both add lines a
reader has to check.

Check: `node {assets}/checks/redundant-branches.mjs {scope}`

## Emptiness of a collection is tested only as `length === 0`, `length > 0`, `size === 0` or `size > 0`.

Pack.

`!items.length` and `if (items.length)` hide a number behind a truth test. One explicit form reads the same everywhere.

Check: `node {assets}/checks/emptiness-tests.mjs {scope}`

## Code never calls `forEach`, `reduce` or `reduceRight`, and never writes a `for...in` loop.

Pack.

`forEach` hides an effect in a callback that cannot `break` or `await`, `reduce` hides a loop in an accumulator, and
`for...in` walks inherited keys. Use `for...of` or a named transform.

Check: `node {assets}/checks/loop-forms.mjs {scope}`

## A counting `for` loop whose counter only steps through one array in order is written as `for...of`.

Pack.

An index that only steps through an array is noise and a source of off-by-one errors. `for...of` says the same thing
directly.

Check: `node {assets}/checks/counting-loops.mjs {scope}`

## The result of `map`, `filter`, `flatMap`, `some`, `every` or `find` is used, never discarded to run effects.

Pack.

These methods build a result. Discarding it means the call ran only for its side effects, which a `for...of` loop states
plainly.

Check: `node {assets}/checks/discarded-results.mjs {scope}`

## Code never builds a record with `Object.fromEntries` outside a boundary with a dependency, and never creates a lookup as `{}` typed as a `Record`.

Pack.

A record built at run time from entries loses its key type, and `{}` typed as a `Record` claims keys it does not have.
Use a `Map`, or a literal with every key.
