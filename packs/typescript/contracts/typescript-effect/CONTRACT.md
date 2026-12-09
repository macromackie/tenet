---
name: typescript-effect
description: TypeScript code that uses Effect carries failures, absent values, time and decoded input in Effect types.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Effect

Effect puts failures, absence, time and decoding into types. These clauses apply only to files that import `effect`, and
keep such code from slipping back to `null`, `throw`, raw promises and timers that the types cannot see.

## In a file that imports `effect`, absent values are typed as `Option`, and `return undefined` is not used.

Pack.

`Option` makes absence a value that the compiler forces every caller to handle, where `undefined` is easy to forget.
Use `Option.none()`, `Option.match`, `Option.map`, `Option.flatMap` or `Option.getOrElse` rather than `return undefined`.

Check: `node {assets}/checks/effect-absent-values.mjs {scope}`

## In a file that imports `effect`, an owned return type or field type never includes `null` or `undefined`.

Pack.

A `null` in an owned type is a second way to say absent beside `Option`, and code then has to handle both. Keep `null`
at the boundary where a schema decodes it.

## In a file that imports `effect`, a field is decoded with `Schema.OptionFromNullOr` or its siblings, never `Schema.NullOr`, `Schema.UndefinedOr` or `Schema.optional`.

Pack.

The `Option` forms decode a missing or null field straight into `Option`, so no `null` enters owned types. The other
forms carry `null` and `undefined` inward.

Check: `node {assets}/checks/effect-optional-fields.mjs {scope}`

## In a file that imports `effect`, code has no `catch` clause, no promise `then`, `catch` or `finally`, and no `new Error`.

Pack.

Effect tracks failures in its error channel. A `catch`, a promise chain or a bare `Error` moves a failure outside it,
where the type no longer shows it.

Check: `node {assets}/checks/effect-plain-errors.mjs {scope}`

## In a file that imports `effect`, an expected failure is a tagged error class, and a throwing foreign call is wrapped once with `Effect.try`.

Pack.

A tagged error can be matched by type, and one `Effect.try` at the foreign call turns its throw into that error once.

## In a file that imports `effect`, a failure is never discarded with `Effect.ignore`, `Effect.ignoreCause`, `Effect.option` or `Effect.orElseSucceed`.

Pack.

These combinators turn a failure into success and lose it. Handle the specific error, or let it fail.

Check: `node {assets}/checks/effect-discarded-failures.mjs {scope}`

## In a file that imports `effect`, code never uses `setTimeout`, `setInterval`, `new Promise` or `Promise.all`, `allSettled`, `any` and `race`.

Pack.

Raw timers and promises run outside Effect's scheduler, so interruption, tracing and tests with a clock do not reach
them. Use `Effect.sleep`, `Schedule` and `Effect.all`.

Check: `node {assets}/checks/effect-raw-scheduling.mjs {scope}`

## In a file that imports `effect`, every `Effect.forEach` passes a numeric `concurrency` option, never `'unbounded'`.

Pack.

Unbounded concurrency starts every task at once and exhausts connections or memory on large inputs. A declared number
states the load.

Check: `node {assets}/checks/effect-concurrency.mjs {scope}`

## In a file that imports `effect`, a schema constant is named in PascalCase and every decode call passes `onExcessProperty: 'error'`.

Pack.

A schema is a type, so it is named like one. Refusing excess properties catches a misspelled or unexpected field at the
boundary.

Check: `node {assets}/checks/effect-schema-decoding.mjs {scope}`

## In a file that imports `effect`, every value that crosses a boundary is decoded with a schema before code reads it.

Pack.

A value read before decoding is trusted without reason. Decode it with a schema at the boundary, and read only the
decoded type.

## In a file that imports `effect`, a retry or poll ends after a declared number of attempts or a declared duration.

Pack.

A retry with no limit turns an outage into a loop that never ends. Bound it by attempts or by time.

## In a file that imports `effect`, `Effect.fn` and `Effect.withSpan` take a nonempty string literal as the operation name.

Pack.

A literal name is searchable in traces and stays stable across refactors. An empty or computed name makes spans
impossible to find.

Check: `node {assets}/checks/effect-span-names.mjs {scope}`
