---
name: typescript-modules
description: TypeScript modules name what they import and export, and their imports form no cycle.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
  - "!**/*.config.ts"
  - "!**/*.config.mts"
  - "!**/*.config.cts"
---

# Modules

A module graph that a reader, Node and every bundler resolve the same way is one less thing to debug. Files named
`*.config.ts` are left out, because the tools that load them fix their names and often require a default export. The
checks read imports with their types, so `import type` counts like any other import.

## A relative import names an existing file by its own name and extension, such as `./run.ts`.

Pack.

Node resolves `./run.ts` without a loader, and a reader can open it. A bare `./run`, a folder, or the emitted
`./run.js` name each depend on a resolver setting that differs between tools. Package imports are not relative and
are not affected.

Check: `node {assets}/checks/relative-import-file.mjs {scope}`

## Modules never import each other in a cycle.

Pack.

In a cycle, one module runs before the other has finished loading, so an import can be `undefined` at the moment it is
read, and the order depends on which file was loaded first. Move what both need into a third module. Type-only and
dynamic imports count, because they still tie the modules together.

Check: `node {assets}/checks/import-cycle.mjs {scope}`

## A module exports by name and never with `export default`.

Pack.

A default export has no name of its own, so every importer picks one, search finds nothing, and a rename does not
reach the callers. Export each value by the name it was declared with. A file that a framework loads by its default
export, such as a Next.js `app/**/page.tsx` or a Storybook story, is left out, as configuration files are.

Check: `node {assets}/checks/no-default-export.mjs {scope}`

## Code uses `import` and `export`, never `require()` or `module.exports`.

Pack.

`require()` loads a module outside the static module graph, so types, bundlers and dead-code tools cannot follow it,
and it fails in an ES module. Use a static `import`, or `await import()` when the module must load late. A `require`
made with `createRequire` is still a `require()`.

Check: `node {assets}/checks/no-require.mjs {scope}`

## An `index.ts` entry point holds only named re-exports such as `export { name } from` and `export * as Name from`, and comments.

Pack.

An entry point that only re-exports is a table of contents. Logic in it is hidden from the files that own the rest.

Check: `node {assets}/checks/entry-point-contents.mjs {scope}`

## No file is named after a sibling folder, such as `invoice-export.ts` beside `invoice-export/`.

Pack.

A file and a folder of the same name make `./invoice-export` ambiguous to readers and resolvers. Move the file into the
folder as its `index.ts`, or rename one of them.

Check: `node {assets}/checks/file-folder-names.mjs {scope}`

## Code re-exports only from an entry point.

Pack.

Re-exports spread through ordinary modules make the public surface impossible to see. Keep them in `index.ts` files.

Check: `node {assets}/checks/re-exports.mjs {scope}`

## Every import statement sits above all other statements of the file, with no blank line inside the import block.

Pack.

Imports at the top show every dependency at a glance, and a gap in the block hides the ones below it. A directive such
as `'use client'` comes first, and a blank line may follow an import for side effects, which splits the sorted imports.

Check: `node {assets}/checks/import-placement.mjs {scope}`

## Import statements are sorted by specifier within groups: built-in modules, packages, aliases, then relative paths.

Pack.

One order means a new import has one place to go, and a diff shows only real changes. Built-in modules use the `node:`
prefix, aliases start with `#`, `@/` or `~/`, and relative paths start with `.`. An import for side effects, such as
`import './global.css'`, runs where it stands, so the imports on each side of it are sorted on their own.

Check: `node {assets}/checks/import-order.mjs {scope}`

## Each module specifier is imported in exactly one statement.

Pack.

Two statements for one module split its names, and a reader has to merge them.

Check: `node {assets}/checks/duplicate-imports.mjs {scope}`

## A statement whose names are all types is written `import type`, and no import statement marks every name with an inline `type`.

Pack.

With type stripping, an import whose names are all types must say so, or the runtime looks for names that do not exist.
One `type` on the statement says it once.

Check: `node {assets}/checks/type-imports.mjs {scope}`

## Code imports a built-in module's names by name, never through a default or `import * as` namespace.

Pack.

A named import shows which parts of a built-in module the file uses. A default or namespace import hides them.

Check: `node {assets}/checks/builtin-imports.mjs {scope}`

## A file imports another source folder only through that folder's `index.ts`, except from its own folder or a folder that contains it.

Pack.

A folder's `index.ts` is its front door. Reaching past it couples a file to another folder's private layout. An
`index.ts` may import from the folders below it, and files in hidden folders, such as generated `.source` files, are
left out.

Check: `node {assets}/checks/folder-imports.mjs {scope}`

## Source folders never use wildcard re-exports `export * from`.

Pack.

A wildcard re-export publishes every name of a module, including the ones added later by accident. List the names.

Check: `node {assets}/checks/wildcard-exports.mjs {scope}`

## One file imports at most 10 distinct modules.

Pack.

A file with many imports does many things. Split it before it becomes the place every change touches.

Check: `node {assets}/checks/import-count.mjs {scope}`

## Server-only modules are never exported from an entry point that browser code imports.

Pack.

A browser bundle that reaches a server module pulls in secrets, database clients and Node built-ins. Keep server code
behind a server-only entry point.
