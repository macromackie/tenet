---
name: rust-function-shape
description: Rust functions are short, shallow and low in complexity.
governs:
  - "**/*.rs"
---

# Function shape

A short, shallow function fits on one screen and has few paths to test. When a function grows past these bounds, split
out a step that has a name of its own.

## A function body holds at most 50 lines of code.

Pack.

Past 50 lines, a function no longer fits on a screen, and a reader must hold more in mind than they can see. Rust sets
no limit on statements, since no Clippy lint counts them. A function that suppresses Clippy's `too_many_lines` with
`#[expect]` is left to that suppression and its reason.

Check: `node {assets}/checks/body-size.mjs {scope}`

## A function has a cyclomatic complexity of at most 10 and nests blocks at most four deep.

Pack.

Each branch is a path to test, and deep nesting hides which conditions hold at a given line. Return early, or move an
inner block into its own function.

Check: `node {assets}/checks/body-complexity.mjs {scope}`
