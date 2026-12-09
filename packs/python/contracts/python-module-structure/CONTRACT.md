---
name: python-module-structure
description: Python modules have one role, bounded size and no copied blocks or generic names.
governs:
  - "**/*.py"
---

# Module structure

A module with one role, a bounded size and specific names is one a person or agent can find, compose, and hold in one
pass. Factor code explicitly into small, hermetic units and converge on one right way per layer instead of duplicating
patterns. These clauses keep modules small, focused and free of copied code.

## A function or class is defined above every function and statement that uses it.

Pack.

Reading top to bottom then never meets a name before its definition. Helpers sit above the code that calls them.

## No two blocks of 100 or more tokens and 10 or more lines are copies of each other.

Pack.

A copied block must be fixed twice, and the second copy is the one that is forgotten. Comments and spacing do not count,
so a reformatted copy is still a copy.

Check: `node {assets}/checks/copied-blocks.mjs {scope}`

## A source file holds at most 300 lines.

Pack.

A file that does not fit in a reader's head usually holds more than one role. Split it along those roles.

Check: `node {assets}/checks/file-length.mjs {scope}`

## A Python module defines at most one class at its top level.

Pack.

One class per module makes the file name say what is inside. Nested classes and `Protocol` helpers inside a class do not
count. A module's error classes may share its `errors.py`, and its schema classes its `schemas.py`.

Check: `node {assets}/checks/class-count.mjs {scope}`

## No module is named `helpers`, `common`, `misc` or `utils`, and no declaration is named with one generic word such as `data`, `item` or `manager`.

Pack.

A generic name says nothing about what the code does, so it collects everything that has no better home. Name the role.

Check: `node {assets}/checks/generic-names.mjs {scope}`

## Code never hand-writes parsing, validation or a provider integration that a dependency already provides.

Pack.

A hand-written parser for a format that a declared dependency already parses repeats its bugs without its fixes.

## A pattern string passed to `re.compile` of 20 or more characters appears in at most one non-test file.

Pack.

Two copies of one pattern drift, and then two modules disagree about what matches. Declare it once and import it.

Check: `node {assets}/checks/repeated-patterns.mjs {scope}`

## A pattern, bound or key derivation that two modules must keep equal is declared once and imported by the other.

Pack.

Two modules that must agree on a limit or a key format agree only by luck when each declares its own copy.

## A source folder holds at most 20 files of one extension directly, and source folders nest at most 4 levels below the source root.

Pack.

A folder with many files or deep nesting hides its structure. Group files by role into subfolders, and keep the tree
shallow. A folder's source root is the nearest folder at or above it that is named `src`, holds `pyproject.toml`,
`setup.py` or `setup.cfg`, or holds a package without being one; without one it is the scope.

Check: `node {assets}/checks/folder-shape.mjs {scope}`
