---
name: typescript-function-shape
description: TypeScript functions stay small enough to read at once, with few parameters, short bodies and shallow nesting.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Function shape

A function that fits on one screen, takes few inputs and reads top to bottom is one a reviewer can check. The checks
find every function, method and arrow function in the JavaScript that remains once types are stripped.

## A function takes at most three parameters.

Pack.

Past three, callers mix up the order and every new input changes every call. Take one object with named fields
instead, which also lets an input be optional without a placeholder argument. Type parameters and `this` do not count.

Check: `node {assets}/checks/parameter-count.mjs {scope}`

## A function body holds at most 50 lines of code.

Pack.

A long body mixes several steps, so a reader cannot hold it at once and a test cannot reach each step alone. Name the
steps as functions. Blank lines and lines with only a comment do not count, and the check measures every function
with a block body, nested functions included in the function that holds them.

Check: `node {assets}/checks/body-length.mjs {scope}`

## Control flow nests at most four blocks deep inside a function.

Pack.

Each level of `if`, loop, `switch` or `try` is one more condition a reader must hold to know when a line runs. Return
early, or move the inner work into a named function. A nested function starts again from zero.

Check: `node {assets}/checks/nesting-depth.mjs {scope}`

## A function body holds at most 10 statements, nested ones included and nested functions counted on their own.

Pack.

Ten statements is about what a reader keeps in mind at once. A statement inside a nested block counts, and a nested
function's statements count only for that function. The `if` of an `else if` and the braces of a `case` body belong to
the statement they continue, so they do not count again.

Check: `node {assets}/checks/statement-count.mjs {scope}`

## A function has a cyclomatic complexity of at most 10.

Pack.

Each branch doubles the paths a test must cover. The count starts at one and adds one for each `if`, loop, `case`,
`catch`, conditional operator, `&&`, `||` and `??`, with nested functions counted on their own.

Check: `node {assets}/checks/cyclomatic-complexity.mjs {scope}`

## Markup written in code nests at most 6 elements deep.

Pack.

Deep markup is a component waiting to be named. A nested element counts, also inside `{...}`, and a fragment `<>` does
not.

Check: `node {assets}/checks/markup-depth.mjs {scope}`

## A function that branches on a closed set gives each case its own function and keeps only the choice in the branching function.

Pack.

Each case in its own function can be read and tested alone, and the branching function shows the choice and nothing
else.

## An owned function takes at most one parameter, an object destructured in its signature, and a callback is never passed by name.

Pack.

One object argument has named fields, so a call reads without the signature, and a callback passed by name hides which
arguments it receives.

## The type of a destructured argument is named for its function plus `Input`, or for its component plus `Props`.

Pack.

A name derived from the function lets a reader find the input type from the call and the call from the type. A parameter
that is not a destructured object is left to other clauses. Type arguments and a qualifying namespace are not part of
the name, and a private method is named without its `#`.

Check: `node {assets}/checks/input-type-names.mjs {scope}`

## A default for an optional field of the argument object is written in the signature, never where the body reads it.

Pack.

A default in the signature is visible to callers and to the type. A default applied in the body is hidden in the code
that reads it.

## A named function declared inside another function captures a variable of that function, or it moves to the top level of its file.

Pack.

A nested function that captures nothing is a top-level function hidden in another one, recreated on every call and
impossible to test alone.
