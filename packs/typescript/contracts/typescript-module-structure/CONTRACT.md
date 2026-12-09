---
name: typescript-module-structure
description: TypeScript modules have one role, bounded size and no copied blocks or generic names.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Module structure

A module that does one thing, in a file of a readable size, under a name that says what it is, is easy for people and
agents to find, compose, and replace. Factor code explicitly around small, hermetic units and converge on one right way
per layer so shared rules live in one canonical place. These clauses bound files and folders and keep copied code out.

## A function or class is declared above every function and statement that uses it.

Pack.

Reading top to bottom then never needs a jump forward to learn what a name means.

## No two blocks of 100 or more tokens and 10 or more lines are copies of each other.

Pack.

Copied blocks fix a bug in one copy and keep it in the other. Move the shared part into one function.

Check: `node {assets}/checks/duplicate-blocks.mjs {scope}`

## A source file declares at most one class and at most one exported function, except namespace files.

Pack.

One class or one exported function per file makes the file name the unit's name. A namespace file is an `index.ts`,
or a file that its entry point re-exports under one name, such as `export * as SitePaths from './site-paths.ts'`. An
`errors` or `schemas` file may group a module's error or schema classes, and a name that a route framework requires,
such as `generateMetadata` or `loader`, does not count.

Check: `node {assets}/checks/one-unit-per-file.mjs {scope}`

## A `.tsx` file exports only components, their props types and framework-required names.

Pack.

Fast refresh and readers both expect a `.tsx` file to hold components. Move other exports to a `.ts` module.

Check: `node {assets}/checks/tsx-exports.mjs {scope}`

## A source file holds at most 300 lines.

Pack.

A file past 300 lines holds more than one idea. Split it along those ideas.

Check: `node {assets}/checks/file-length.mjs {scope}`

## No file is named `helpers`, `common`, `misc` or `utils`, and no declaration is named with one generic word such as `data`, `item` or `manager`.

Pack.

A generic name says nothing about what the file or value holds, so everything drifts into it. Name the thing.

Check: `node {assets}/checks/generic-names.mjs {scope}`

## Code never hand-writes parsing, validation or a provider integration that a dependency already provides.

Pack.

A hand-written parser or validator duplicates a maintained dependency and misses its edge cases. Use the dependency.

## A regular expression literal of 20 or more characters appears in at most one non-test file.

Pack.

A long pattern copied into two files drifts when one copy is fixed. Declare it once and import it.

Check: `node {assets}/checks/repeated-patterns.mjs {scope}`

## A pattern, bound or key derivation that two modules must keep equal is declared once and imported by the other.

Pack.

Two copies of a rule that must agree will disagree after the next change. One declaration makes agreement a fact.

## A source folder holds at most 20 files of one extension directly, and source folders nest at most 4 levels below the source root.

Pack.

A wide folder hides its structure, and a deep one hides its files. The limits keep both visible. The source root is
a package's `src`, `test` or `tests` folder when the file is in one, else the folder that holds the package's
`package.json`.

Check: `node {assets}/checks/folder-shape.mjs {scope}`

## A types file declares only types, and a constants file declares only named constants.

Pack.

A types file that also computes, or a constants file that also runs code, is a module with two roles.

Check: `node {assets}/checks/types-and-constants-files.mjs {scope}`
