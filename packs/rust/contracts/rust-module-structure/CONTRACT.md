---
name: rust-module-structure
description: Rust modules have one role, bounded size and no copied blocks or generic names.
governs:
  - "**/*.rs"
---

# Module structure

A module does one job and stays small enough for a person or agent to read and compose cleanly. Factor code explicitly
into small, hermetic units and converge on one right way per layer so a fact shared by two modules is declared once.
Code is not copied, and names say what a module is for.

## A function is defined above the functions that call it, so a file reads from helpers to the public function.

Pack.

Reading from helpers down to the public function means each name is defined before it is used, so a file reads in one
pass.

## No two blocks of 100 or more tokens and 10 or more lines are copies of each other.

Pack.

Copies drift apart. A fix lands in one copy, and the other keeps the bug.

Check: `node {assets}/checks/duplicate-blocks.mjs {scope}`

## A source file holds at most 300 lines.

Pack.

A file past 300 lines usually holds more than one job. Split it along those jobs.

Check: `node {assets}/checks/file-length.mjs {scope}`

## No module is named `helpers`, `common`, `misc` or `utils`, and no declaration is named with one generic word such as `data`, `item` or `manager`.

Pack.

A generic name says nothing about what the module or value is, so everything ends up in it. Name it for its job.

Check: `node {assets}/checks/generic-names.mjs {scope}`

## Code never hand-writes parsing, validation or a provider integration that a dependency already provides.

Pack.

Hand-written parsing and validation miss the edge cases a maintained library already handles, and they need their own
tests.

## A pattern string passed to `Regex::new` of 20 or more characters appears in at most one non-test file.

Pack.

A long pattern copied into two files drifts. Declare it once and import it.

Check: `node {assets}/checks/regex-patterns.mjs {scope}`

## A pattern, bound or key derivation that two modules must keep equal is declared once and imported by the other.

Pack.

When two modules must agree on a value, two declarations will one day disagree. One declaration that both import cannot.

## A source folder holds at most 20 files of one extension directly, and source folders nest at most 4 levels below the source root.

Pack.

A folder with many files or deep nesting is hard to scan. Group related files into a named subfolder, and flatten
nesting that adds no meaning.

Check: `node {assets}/checks/folder-size.mjs {scope}`
