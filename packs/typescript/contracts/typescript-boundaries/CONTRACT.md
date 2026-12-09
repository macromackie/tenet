---
name: typescript-boundaries
description: TypeScript packages import only declared dependencies and entry points, and read the environment in one settings module.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "**/package.json"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Boundaries

A package is an explicit, composable, hermetic unit with a single front door. Converge on one canonical path for
configuration, external I/O, and cross-package imports so people and agents can test or move any package in isolation.
These clauses keep imports going through declared dependencies and public entry points, and keep the environment read in
one place, so a package can move or be published without surprises.

## Code reads `process.env` and `import.meta.env` only in a settings module.

Pack.

Environment reads spread through the code make every module depend on the process it runs in, and a missing variable
fails far from its cause. Read the environment in one module named `settings` or `config` and pass the result in.

Check: `node {assets}/checks/environment-reads.mjs {scope}`

## A package imports another package only through its declared dependency and public entry point, never through its private modules.

Pack.

A private module of another package can change or vanish in any release. Import the name the package exports from its
entry point, or ask its owner to export it.

## Every package that a TypeScript package imports is declared as a dependency in its own `package.json`.

Pack.

An undeclared package works only while some other package happens to install it, and breaks on a clean install. Declare
each imported package in the `package.json` nearest to the file.

Check: `node {assets}/checks/undeclared-dependencies.mjs {scope}`

## Every export is imported by another source file or listed in the package `exports` map; a name used only in its own file is private.

Pack.

An export nobody imports is dead code that still has to be kept working. Remove the `export`, or remove the code. A
re-export counts as imported when another file imports the same name from any module along its chain, and test files
and the files under a `test` or `tests` folder are left out.

Check: `node {assets}/checks/unused-exports.mjs {scope}`

## Every dependency listed in a `package.json` is imported by a source file or named in a configuration file.

Pack.

An unused dependency costs install time and supply-chain exposure for nothing. Remove it from the manifest.

Check: `node {assets}/checks/unused-dependencies.mjs {scope}`

## A package lists its supported entry points in the `exports` map of its `package.json`.

Pack.

The `exports` map is the package's public surface: Node and bundlers refuse every path it leaves out. Listing the entry
points makes the boundary a fact instead of a convention.

Check: `node {assets}/checks/exports-map.mjs {scope}`
