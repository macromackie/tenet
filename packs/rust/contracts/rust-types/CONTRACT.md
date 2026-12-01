---
name: rust-types
description: Rust types own their invariants, with one impl block, uniform field visibility and no global mutable state.
governs:
  - "**/*.rs"
---

# Types

A type owns its data and its rules. Its methods live in one block, its fields are all public or all private, and no
global holds state that any code can change.

## A type has at most one inherent `impl` block per file for the same self type.

Pack.

One block shows everything a type can do in one place. Trait implementations are separate blocks and do not count.

Check: `node {assets}/checks/one-inherent-impl.mjs {scope}`

## A struct has either all private fields or all public fields, and no field has scoped visibility such as `pub(crate)`.

Pack.

A mix of public and private fields gives a type rules that some code can bypass. Make every field public for plain data,
or every field private behind methods.

Check: `node {assets}/checks/field-visibility.mjs {scope}`

## Code declares no global mutable state: no `static mut`, no `static` holding a lock, cell, atomic or lazy value, and no `thread_local!`.

Pack.

Global mutable state couples every user of it, makes tests depend on their order, and hides who changes it. Pass the
state to the code that needs it.

Check: `node {assets}/checks/no-global-state.mjs {scope}`

## A counter or limit that several functions change has its own type that holds it privately and changes it through methods.

Pack.

A shared counter that any function can change has no owner of its rules. Its own type can keep its bounds and name each
change.
