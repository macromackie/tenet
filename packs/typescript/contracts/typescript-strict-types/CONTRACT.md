---
name: typescript-strict-types
description: TypeScript types say only what the compiler can check, and no code turns the checks off.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Strict types

The compiler is the cheapest reviewer a TypeScript codebase has. These clauses keep it able to see every value.
The checks read `.ts`, `.mts` and `.cts` files outside `node_modules`, `.git`, `.tenet` and `.contracts`, and skip
declaration files. They use Node's own type stripper, so a file that does not strip leaves them undecided.

## Code never writes the `any` type.

Pack.

`any` switches the compiler off for every value it touches, and it spreads through assignments and returns. Write
`unknown` and narrow it with a check the compiler follows, or name the real type. A property or method that happens to
be called `any` is fine.

Check: `node {assets}/checks/no-any.mjs {scope}`

## Code never asserts a type with `as`, except `as const`.

Pack.

`value as Invoice` tells the compiler a type it cannot verify, and it stays wrong silently when the data changes.
Narrow the value with `typeof`, `in` or a discriminant, or decode it at the boundary. `as const`, renamed imports and
key remapping in a mapped type are not assertions.

Check: `node {assets}/checks/no-as-assertion.mjs {scope}`

## Code never asserts with a postfix `!` that a value is not null or undefined.

Pack.

`prices.get(sku)!` moves a crash from the line that knows why to some later line that does not. Check for the missing
value and say what is missing. A definite assignment such as `let total!: number` is not an assertion on a value.

Check: `node {assets}/checks/no-non-null-assertion.mjs {scope}`

## No comment silences the compiler with `@ts-ignore` or `@ts-nocheck`.

Pack.

These directives hide every error on a line or in a file, including the ones nobody has seen yet. Fix the type. When a
test must pass a wrong type on purpose, `@ts-expect-error` with a reason fails as soon as the error goes away.

Check: `node {assets}/checks/no-ts-ignore.mjs {scope}`

## Source uses only TypeScript syntax that erases to plain JavaScript.

Pack.

Node, Deno, Bun and fast build tools run TypeScript by deleting its types. An `enum`, a `namespace` with values, a
parameter property, `import =` or a `<Type>value` assertion has to be compiled instead, and runs differently from what
it reads like. Use a union of literals or an object, a module, and fields assigned in the constructor.

Check: `node {assets}/checks/erasable-syntax.mjs {scope}`

## An exported function or method declares its return type and the type of each parameter that has no default value.

Pack.

Declared types at the export are the module's contract. An inferred type changes whenever the body changes, and every
importer changes with it. The methods of an exported class count as exported.

Check: `node {assets}/checks/export-signatures.mjs {scope}`

## Code never writes a type predicate such as `x is T` or an assertion signature such as `asserts x is T`.

Pack.

A type predicate or assertion signature is an unchecked claim, just like `as`. Return a decoded value, or a union the
caller can narrow.

Check: `node {assets}/checks/type-predicates.mjs {scope}`

## A type parameter that only the return type uses is never declared, such as `parseJson<Value>(text): Value`.

Pack.

A type parameter that no argument fixes is chosen by the caller, so it is an `as` assertion in disguise. Decode the
value, or return `unknown`.

Check: `node {assets}/checks/return-only-type-parameters.mjs {scope}`
