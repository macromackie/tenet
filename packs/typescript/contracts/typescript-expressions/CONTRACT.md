---
name: typescript-expressions
description: TypeScript expressions pick values with statements and lookups, and keep call nesting and markup conditions flat.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Expressions

An expression is easiest to read when each value has a name and each choice is a statement. These clauses keep
conditionals, nested calls, inline functions and markup conditions out of expressions.

## Code never uses a conditional operator such as `isReady ? total : 0`, nested or not.

Pack.

A conditional operator packs a branch into an expression, and nesting it makes the branch unreadable. Use an `if` or a
lookup.

Check: `node {assets}/checks/conditional-operators.mjs {scope}`

## Code never imitates a conditional operator with logical operators, such as `isReady && total || 0`.

Pack.

`a && b || c` returns `c` when `b` is falsy, which is rarely what the writer meant. Write the branch as a statement.

Check: `node {assets}/checks/logical-conditionals.mjs {scope}`

## Code never computes a value with an immediately invoked function expression.

Pack.

An immediately invoked function is a block that needs a name. Declare the function and call it.

Check: `node {assets}/checks/immediate-functions.mjs {scope}`

## Code never writes sibling markup children on a condition and its negation, such as `{isPaid && <A />}` beside `{!isPaid && <B />}`.

Pack.

Two children on a condition and its negation are an `if` and an `else` written twice. Choose the element in one place.

Check: `node {assets}/checks/negated-markup-pairs.mjs {scope}`

## A component never returns nothing when only a boolean prop decides it, such as `if (!isVisible) { return null; }`.

Pack.

A component that renders nothing based on one boolean makes its parent read the component to see why. Let the parent
decide whether to render it.

Check: `node {assets}/checks/boolean-render-guards.mjs {scope}`

## One expression holds at most the declared maximum of logical operators `&&`, `||` and `??`.

Pack.

A long chain of logical operators hides which condition decides. Name the parts. The limit is three operators per
expression.

## A call, `new` expression or `await` never appears inside the arguments of another call or `new` expression.

Pack.

A call inside an argument list runs before the outer call, which hides the order and the intermediate value. Bind each
result to a name. Each argument of `pipe(...)` or `.pipe(...)` may be one call, a function or markup element starts a
fresh count, and `schemas` and `errors` files are left out, because they nest builders by design.

Check: `node {assets}/checks/nested-calls.mjs {scope}`

## An `await` or `yield*` value is bound to a name before a member is read from it.

Pack.

`(await readOrder()).total` hides the awaited value. Bind it first, so a reader and a debugger can see it.

Check: `node {assets}/checks/awaited-members.mjs {scope}`

## A function written as a field or element of an object or array passed to a call is bound to a name first.

Pack.

An inline function inside a call's object or array has no name in a stack trace or a review. Name it.

## An object literal never holds a method or a function-valued property; its functions are declared by name and listed.

Pack.

A function inside an object literal is a declaration without a name of its own. Declare it and list it in the object.

Check: `node {assets}/checks/object-literal-functions.mjs {scope}`
