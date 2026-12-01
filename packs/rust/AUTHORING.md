# Authoring the Rust pack

This page covers what is specific to the Rust pack: the helper library in `lib/` and how to write Rust cases.

## The helper library

Checks import everything from `./lib/index.mjs`. Sync copies `lib/` into `assets/checks/lib/` of each contract that has
checks, so a source contract never holds its own copy. Every helper takes one object argument.

| Helper                                                                                     | What it gives                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runCheck({ inspect, skip })`                                                              | Runs `inspect({ scope, source })` on each `.rs` file the check judges and prints the findings. `skip(file)` leaves files out. A file that does not tokenize is skipped with a note.                                                                                              |
| `runScopeCheck({ inspect })`                                                               | Runs `inspect({ scope })` once and prints the findings it returns, for checks that read manifests or several files. With `TENET_FILES` set it prints only findings in listed files. It exits 2 only when the scope folder or the list cannot be read, or the check itself fails. |
| `printFindings({ findings })`                                                              | Prints `TENET_FINDING:` lines and sets exit code 0 or 1.                                                                                                                                                                                                                         |
| `readSource({ file, scope })`, `parseSource({ file, text })`                               | A `Source`: `text`, `tokens`, `code` (tokens without comments), `partners` (bracket pairs in `code`) and `path`.                                                                                                                                                                 |
| `tokenizeSource({ text })`                                                                 | Tokens with `kind`, `value`, `name`, `doc`, `start` and `end`. Kinds are `char`, `comment`, `identifier`, `lifetime`, `number`, `punctuator` and `string`.                                                                                                                       |
| `findItems({ source })`                                                                    | Items with `kind`, `name`, `keyword`, `first`, `end`, `body`, `parent`, `visibility`, `qualifiers`, `attributes`, `docs` and `trait`, as indices into `code`.                                                                                                                    |
| `findAttributes({ source })`                                                               | Attributes with `name`, `text`, `inner`, `start`, `open` and `close`.                                                                                                                                                                                                            |
| `joinTokens({ code, from, to })`, `skipAngles({ code, index })`                            | Text of a token range, and the index after a `<...>` group.                                                                                                                                                                                                                      |
| `readComments({ source })`, `readCommentLines({ token })`                                  | Comments as text, with adjacent `//` lines of one doc kind joined.                                                                                                                                                                                                               |
| `readCargo({ scope })`                                                                     | Every manifest, package and workspace of the scope, read once per process as context, whatever `TENET_FILES` lists. A manifest that does not parse is skipped with a note.                                                                                                       |
| `findPackage`, `isCrateRoot`, `isLibraryRoot`                                              | The package that owns a file, and whether a file is a crate or library root.                                                                                                                                                                                                     |
| `readManifest({ file, scope })`, `parseManifest({ file, text })`, `lookup({ key, value })` | A TOML subset: the value tree plus entries with `key`, `line`, `value` and their `comments`.                                                                                                                                                                                     |
| `isTestPath`, `isTestItem`, `findTestSpans`, `isInSpans`                                   | Test code by path (`tests/`, `benches/`) and by item (`#[test]`, `#[cfg(test)]`).                                                                                                                                                                                                |
| `readTestFiles({ scope })`                                                                 | A predicate that is true for test paths and for the files of `#[cfg(test)] mod name;` and their children. It reads every source as context.                                                                                                                                      |
| `findModuleFile`, `readModuleFolder`                                                       | The file of a `mod name;` declaration: `name.rs` or `name/mod.rs`.                                                                                                                                                                                                               |
| `listFiles({ match, scope })`, `listSourceFiles({ scope, skip })`                          | The files a check judges: the paths that `TENET_FILES` lists when it is set, otherwise the walk of the scope without `target`, `node_modules`, `.git`, `.tenet` and `.contracts`. `listSourceFiles` keeps the `.rs` files.                                                       |
| `walkFiles({ match, scope })`                                                              | The walk alone, whatever `TENET_FILES` says: only for files read for context.                                                                                                                                                                                                    |
| `readSources({ files, scope })`, `skipUnreadable({ file, read })`                          | Read files and skip each one that cannot be read, with `check note: skipped <path>: <reason>` on standard error. `skipUnreadable` wraps any reader, such as `readManifest`, and returns undefined for a skipped file.                                                            |
| `locateOffset`, `matchBrackets`                                                            | Offset to line and column, and bracket pairs.                                                                                                                                                                                                                                    |
| `SourceError`                                                                              | Thrown for text that does not tokenize or parse, with the file and line in its message. The lib's readers skip such a file.                                                                                                                                                      |

A small check, `typed-discard.mjs`:

```js
/** Find each `let _ =` that discards a value without naming its type. */
import { runCheck } from "./lib/index.mjs";

/**
 * The untyped discards of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code
    .filter(
      (token, index) =>
        token.value === "let" && code[index + 1]?.value === "_" && code[index + 2]?.value === "=",
    )
    .map((token) => ({
      label: "`let _ =` hides what it discards; write `let _: T =` or handle the value",
      offset: token.start,
    }));
}

await runCheck({ inspect });
```

Work on `code`, not on `text`, so that strings and comments never match. Never list files with `readdir` or a glob:
take judged files from `listSourceFiles` or `listFiles`, and read them with `runCheck`, `readSources` or
`skipUnreadable`. A fault of the check itself throws, and the run helper exits with 2.

The tokenizer and item finder read all 4940 `.rs` files of a local Cargo registry (`~/.cargo/registry/src`) without a
skip, and the manifest reader all 235 of its `Cargo.toml` and other TOML files.

## Rust cases

- Give each tree a `Cargo.toml` when the check needs a package, a library root or a workspace. Without one,
  `readCargo` finds no package.
- Put root keys of a TOML file before its first table header. A dotted key such as `lints.workspace = true` written
  after `[package]` belongs to that table.
- Declare every module file the case holds with `mod name;`, so that the tree is a crate that could compile.
- A rewrite case shows a lookalike that holds: the pattern inside a string, a comment, a test module or a test folder.
- Mark test code the way Rust does: `#[cfg(test)]`, `#[test]`, or files under `tests/` and `benches/`. A check that
  also exempts `examples/` says so with `skip`.
- Keep generator scripts in a private scratch folder. Commit only the cases files and trees.

## Tests

Run `node --test tests/*.test.mjs` from this folder. `checks.test.mjs` runs each check three times on each case of a
finished contract. `cases.test.mjs` checks the cases files, the trees and unused assets, and prints how many contracts
are not finished. `lib.test.mjs` covers the tokenizer and the readers.
