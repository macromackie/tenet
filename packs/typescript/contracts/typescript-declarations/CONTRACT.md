---
name: typescript-declarations
description: TypeScript bindings, classes, types and module state are immutable, named and minimal.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Declarations

Bindings, classes, types and module state are declared in one way each. These clauses favor constants, factory
functions, read-only types and named aliases, so data changes only where a reader expects it to.

## A function whose documentation promises to leave an input unchanged leaves that input and its contents unchanged on success and on error.

Pack.

A caller that is promised an unchanged input relies on it after the call, also when the call fails half way. Copy before
changing anything.

## A fallback is used only when an input is absent, so zero, false and empty values that a caller passes are kept.

Pack.

`value || fallback` throws away a `0`, `false` or `''` that the caller passed on purpose. Fall back only when the value
is missing.

## A class is declared only where a runtime or library requires one, and every other unit that holds state is a factory function.

Pack.

A class mixes state, behavior and `this` binding. A factory function that closes over its state is easier to test and
cannot lose `this`.

## A class field is `readonly` with a `#` private name, and the `private`, `protected` and `public` keywords are not used.

Pack.

A `#` name is private at run time, not only in types, and `readonly` stops accidental writes. The TypeScript access
keywords add nothing that these do not.

Check: `node {assets}/checks/class-fields.mjs {scope}`

## No class is `abstract` and no class extends another class that the repository declares.

Pack.

Inheritance between owned classes spreads one behavior over several files and couples them. Compose functions instead.

Check: `node {assets}/checks/class-inheritance.mjs {scope}`

## Code never declares a variable with `var`, and every `let` has an initializer that is not `null` or `undefined`.

Pack.

`var` is scoped to the function, not the block, and a `let` without a value is `undefined` until some branch assigns it.
Declare each binding with its value.

Check: `node {assets}/checks/variable-declarations.mjs {scope}`

## A binding that is never reassigned is declared with `const`.

Pack.

`const` tells a reader the binding never changes, so they need not search for assignments.

Check: `node {assets}/checks/prefer-const.mjs {scope}`

## Code adds or subtracts one with `+= 1` or `-= 1`, never `++` or `--`.

Pack.

`++` and `--` mix a read and a write in one expression and behave differently before and after. `+= 1` says what it
does.

Check: `node {assets}/checks/increment-operators.mjs {scope}`

## A function bound to a variable is a function declaration or a constant annotated with a function type.

Pack.

A declaration or an annotated constant gives the function a name and a checked type. An untyped arrow bound to a
variable gets neither from the reader's point of view.
An arrow that reads `this` stays an arrow, because a function declaration would lose that `this`.

Check: `node {assets}/checks/function-bindings.mjs {scope}`

## A `let` is reassigned only inside a loop that carries its value or a callback, and no value is chosen by assigning in each branch.

Pack.

A value chosen by assigning in each branch can miss a branch and stay `undefined`. Compute it with a function or a
lookup, and keep `let` for values that a loop carries.

## A function member of an interface or object type is declared as a property with a function type, never as a method signature.

Pack.

A method signature is checked bivariantly, so a wrong callback type slips through. A property with a function type is
checked strictly.

Check: `node {assets}/checks/method-signatures.mjs {scope}`

## A function never assigns to a parameter or its properties, and never calls `push`, `splice`, `set`, `add` or `delete` on a parameter's value.

Pack.

A function that changes its input changes the caller's data behind its back. Return a new value.

Check: `node {assets}/checks/parameter-mutation.mjs {scope}`

## Code never calls `sort` or `reverse` on an array and never uses the `delete` operator; it uses `toSorted`, `toReversed` and rest destructuring.

Pack.

`sort`, `reverse` and `delete` change the array or object in place, which every other holder then sees. The copying
forms leave the input as it was. A `sort` that takes the array as an argument, such as Effect's
`Array.sort(items, order)`, already returns a new array.

Check: `node {assets}/checks/in-place-mutation.mjs {scope}`

## An array type is written `readonly T[]` and a tuple type `readonly [A, B]`, never `Array<T>` or `ReadonlyArray<T>`.

Pack.

A read-only array type stops writes through that reference, and one spelling keeps types easy to read.

Check: `node {assets}/checks/array-types.mjs {scope}`

## A module-level object or array literal ends with `as const`, and the constant holding it carries no type annotation.

Pack.

`as const` keeps the literal types and makes the value read-only. An annotation would widen it again. Test files and
files under a `scripts` folder are left out, because their top level builds fixtures or runs the program.

Check: `node {assets}/checks/const-literals.mjs {scope}`

## A module-level `Set` or `Map` constant is annotated `ReadonlySet<T>` or `ReadonlyMap<K, V>`, and no literal is wrapped in `Object.freeze`.

Pack.

A read-only type stops other modules from changing shared module state, which `Object.freeze` does only shallowly and
only at run time.
Test files and files under a `scripts` folder are left out, because their top level builds fixtures or runs the
program.

Check: `node {assets}/checks/readonly-collections.mjs {scope}`

## No module-level or static state changes after the module loads, and each cache lives in its owner.

Pack.

Module state that changes is global state: tests leak into each other and order matters. A cache belongs to the object
that owns its lifetime.

## An object type is declared as a `type` alias, never as an `interface`, except to augment a dependency's declaration.

Pack.

A `type` alias cannot be merged by accident, and one form for object types keeps declarations alike. `interface` remains
for augmenting a dependency's declaration.

Check: `node {assets}/checks/interfaces.mjs {scope}`

## An object type is never written inline in a parameter, return type, property or type argument; it has a named alias.

Pack.

An inline object type has no name to search for and is repeated at every use. Name it once.
