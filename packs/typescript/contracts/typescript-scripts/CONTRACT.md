---
name: typescript-scripts
description: TypeScript scripts are `.mts` files that Node runs directly, with a top level that only declares and starts.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Scripts

A repository script should run with `node` alone and read top to bottom. These clauses keep scripts as `.mts` files
with a shebang, a top level that only declares and starts, and asynchronous Node calls. A file is an executable when it
starts with `#!` or sits directly in a `scripts` or `bin` folder, other than a test file or the folder's `index.ts`
entry point. Its helper modules are the files it imports by a relative path, and the files those import.

## An executable file holds only imports, declarations and at most one final statement that runs its main program.

Pack.

Work at the top level runs on import and cannot be tested. Declarations followed by one call to `main()` keep the
program in functions.

Check: `node {assets}/checks/executable-top-level.mjs {scope}`

## A file that other modules import never also serves as an executable entry point.

Pack.

A module that also runs as a program does its work when imported. Keep the program in its own file that imports the
module.

## A repository script is a `.mts` file that starts with `#!/usr/bin/env node` and runs without a loader or runner.

Pack.

Node runs `.mts` directly with type stripping, so a script needs no build step, no loader and no runner. The shebang
makes the file executable on its own.

Check: `node {assets}/checks/script-files.mjs {scope}`

## A script and its helper modules never call synchronous Node functions such as `readFileSync` or `execFileSync`.

Pack.

A synchronous call blocks the event loop, so a script cannot overlap its work or be reused by a server.
`node:fs/promises` and `execFile` from `node:child_process` with `promisify` do the same work without blocking.

Check: `node {assets}/checks/sync-calls.mjs {scope}`
