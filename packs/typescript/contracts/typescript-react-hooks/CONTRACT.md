---
name: typescript-react-hooks
description: React components call hooks in a fixed order, unconditionally, with owned state and effects.
governs:
  - "**/*.tsx"
---

# React hooks

React matches hooks to state by call order. These clauses keep that order fixed and readable, and keep effects to what
effects are for. The checks treat a function as a component or hook when its name starts with a capital or with `use`
and a capital, and they read `.tsx` files.

## Every `useState` call is destructured into a value and a setter named `set` plus the value's name, such as `[draft, setDraft]`.

Pack.

A fixed pair of names lets a reader find every write of a state value by searching for its setter.

Check: `node {assets}/checks/state-pairs.mjs {scope}`

## State, ref and context hooks are called before every other hook, and effect hooks are called after every other hook.

Pack.

State, refs and context first, then derived values and callbacks, then effects: a reader finds what a component holds
before what it does.

Check: `node {assets}/checks/hook-order.mjs {scope}`

## A hook is never called conditionally, in a loop or after an early return.

Pack.

React matches each hook call to its state by position. A call that runs only sometimes shifts every later hook onto the
wrong state.

Check: `node {assets}/checks/conditional-hooks.mjs {scope}`

## An effect body never calls a state setter synchronously; it sets state only in a listener or after an `await`.

Pack.

A setter called straight from an effect renders twice and can loop. Compute the value during render, or set it from the
event that caused it.

Check: `node {assets}/checks/effect-setters.mjs {scope}`

## A value derivable from props and state is computed during render, never mirrored into state through an effect.

Pack.

A mirrored value is a second copy that lags one render behind and can drift. Compute it from props and state where it is
used.
