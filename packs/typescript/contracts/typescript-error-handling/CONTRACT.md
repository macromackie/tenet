---
name: typescript-error-handling
description: TypeScript code throws real errors and never makes one disappear.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Error handling

An error that loses its stack, or that nobody sees, costs more than the crash it replaced. These clauses keep every
failure visible. The checks read the JavaScript that remains once types are stripped, so a type never hides a
statement from them.

## Code throws only `Error` objects, never a string, number or other literal.

Pack.

A thrown string has no stack trace and no `cause`, and `catch (error)` code that reads `error.message` gets
`undefined`. Throw `new Error(...)` or a subclass that names the failure. Literals are strings, numbers, templates,
regular expressions, object and array literals, `null`, `undefined`, `true` and `false`.

Check: `node {assets}/checks/throw-literal.mjs {scope}`

## A `catch` block is never empty.

Pack.

An empty `catch` turns a failure into wrong data that surfaces far away. Handle the error, rethrow it with a `cause`,
or record it where someone will see it. A comment alone does not count: it explains the silence but does not end it.

Check: `node {assets}/checks/empty-catch.mjs {scope}`

## A promise rejection is never swallowed by an empty `.catch()` callback.

Pack.

`.catch(() => {})` and `.catch(() => undefined)` turn a failed request into a quiet success with no value. Handle the
rejection, or leave the promise to fail where it is awaited.

Check: `node {assets}/checks/empty-catch-callback.mjs {scope}`

## A `new Promise` executor is never an `async` function.

Pack.

The promise constructor ignores the promise that an `async` executor returns, so anything it throws after its first
`await` is lost and the outer promise never settles. Await the work in an `async` function, and keep `new Promise`
for wrapping a callback.

Check: `node {assets}/checks/async-executor.mjs {scope}`

## Code that holds an external resource releases it in a `finally` block that runs when the caller fails.

Pack.

A connection, file handle or lock that is released only on success leaks on the first failure, and the leak shows up
later as exhaustion somewhere else. Release it in `finally`, or in a helper that does.
