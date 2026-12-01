# Writing Python pack checks and cases

The general guide to pack contracts is [`../AUTHORING.md`](../AUTHORING.md). This file covers what is specific to the
Python pack: the helpers in `lib/`, a small example check, and how to write Python cases.

Checks are dependency-free Node `.mjs` scripts, also for Python code, because the sandbox always has Node and may not
have Python. A check exits 0 when its clause holds, 1 when it is violated and 2 when the scope cannot be read. It prints
one `TENET_FINDING: {json}` line per violation.

## The helpers in `lib/`

Sync copies `lib/` into `assets/checks/lib/` of every contract that has checks, so a check imports
`./lib/index.mjs`. Never put a copy of `lib/` in a contract folder.

| Helper                                                            | What it gives                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `runCheck({ inspect, skip })`                                     | Reads every `.py` file the check judges, calls `inspect({ scope, source })` on each, and prints the violations it returns as `{ label, offset }`. `skip(file)` leaves files out. A file that is not valid Python is skipped with a note.                                                                                                                                                                                                                                       |
| `runScopeCheck({ inspect })`                                      | For checks that compare files: `inspect({ scope })` returns located findings `{ column, label, line, path }`. With `TENET_FILES` set it prints only findings in listed files. It exits 2 only when the scope folder or the list cannot be read, or the check itself fails.                                                                                                                                                                                                     |
| `printFindings({ findings })`                                     | Prints findings and sets the exit code. Both runners use it.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `listSourceFiles({ scope, pattern, skip })`                       | The files the check judges whose name matches `pattern` (`.py` by default), sorted, from `listFiles`.                                                                                                                                                                                                                                                                                                                                                                          |
| `listFiles({ match, scope })`                                     | The one source of judged files: the paths that `TENET_FILES` lists when it is set, otherwise the walk of the scope without `.git`, `.venv`, `venv`, `node_modules`, `__pycache__`, `site-packages`, `.tenet` and `.contracts`. `match(file)` gets the relative path.                                                                                                                                                                                                           |
| `walkFiles({ match, scope })`                                     | The walk alone, whatever `TENET_FILES` says: only for files a check reads for context, such as the lockfiles beside a `pyproject.toml`.                                                                                                                                                                                                                                                                                                                                        |
| `readSources({ files, scope })`, `skipUnreadable({ file, read })` | Read files and skip each one that cannot be read, with `check note: skipped <path>: <reason>` on standard error. `skipUnreadable` wraps any reader, such as a TOML reader, and returns undefined for a skipped file.                                                                                                                                                                                                                                                           |
| `readSource({ file, scope })`, `parseSource({ file, text })`      | A `Source`: `text`, `tokens` (comments included), `code` (no comments), `partners` (each bracket's mate in `code`) and `statements`.                                                                                                                                                                                                                                                                                                                                           |
| `tokenizeSource({ text })`                                        | The tokenizer. Kinds are `comment`, `dedent`, `indent`, `name`, `newline`, `number`, `operator` and `string`. A token has `start`, `end`, `line`, `column`, `endLine`; a string also has `prefix` (lower case) and `quote`. It follows CPython on every string prefix, triple quotes, f-strings with nested quotes and format specs, line joining and indentation, and throws `SourceError` on input that is not Python; `parseSource` names the file and line in its message. |
| `readStatements({ code, partners })`                              | The statement tree, already in `source.statements`. A statement has `keyword` (`if`, `def`, `return`, `@`, or `''` for an expression or assignment), `from` and `to` (its own tokens in `code`, a header without its colon), `body`, `branches` (`elif`, `else`, `except`, `finally`), `decorators`, `isAsync`, `line` and `endLine`. `match` and `case` are keywords only where they head a block.                                                                            |
| `walkStatements({ statements, visit })`                           | Visits every statement, its body and its branches, with the compound statements that hold it as `ancestors`.                                                                                                                                                                                                                                                                                                                                                                   |
| `findDefinitions({ source })`                                     | Every `def` and `class`: `name` and `open` (the `(` of its parameters or bases) as indexes into `code`, `decorators` as `{ name, open, statement }` with dotted names such as `pytest.mark.skip`, and `owner`, the nearest enclosing `def` or `class`.                                                                                                                                                                                                                         |
| `findImports({ source })`                                         | Every name an import binds: `{ bound, level, module, name, offset }`. Use it to follow aliases, such as `from contextlib import suppress as quiet`.                                                                                                                                                                                                                                                                                                                            |
| `splitArguments({ code, open, partners })`                        | The comma-separated parts inside a bracket, as index ranges.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `readStringBody({ token })`                                       | The text between a string's quotes, escapes left as written.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `isTestPath({ file })`                                            | True for `test_*.py`, `*_test.py`, `conftest.py` and anything under a `test` or `tests` folder.                                                                                                                                                                                                                                                                                                                                                                                |
| `locateOffset({ offset, text })`                                  | The 1-based line and column of an offset. Columns count UTF-16 units, as in the TypeScript pack.                                                                                                                                                                                                                                                                                                                                                                               |

The tokenizer and the statement reader were compared with CPython's `tokenize` and `ast` on 2347 files of the standard
library and installed packages, and agree on every token, definition and statement count. All 5364 files under
`/usr/local/lib/python3.13` and 24661 files of 55 virtual environments read without a skip. `tests/tokenizer.test.mjs`
keeps the tricky inputs, among them the two that once failed: a string right after a name inside an f-string field,
as in `{"," if one else""}`, and a backslash before a brace in an f-string, as in `rf'\{{'`.

## An example check

```js
/** Find each call of `breakpoint()`. */
import { runCheck } from "./lib/index.mjs";

/**
 * The breakpoints of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code
    .filter(
      (token, index) =>
        token.kind === "name" &&
        token.value === "breakpoint" &&
        code[index - 1]?.value !== "." &&
        code[index + 1]?.value === "(",
    )
    .map((token) => ({
      label: "remove this `breakpoint()` before committing",
      offset: token.start,
    }));
}

await runCheck({ inspect });
```

Never list files with `readdir` or a glob: take judged files from `listSourceFiles` or `listFiles`, and read them with
`runCheck`, `readSources` or `skipUnreadable`, so that `TENET_FILES` and skipped files work the same in every check.

Work on tokens and statements, never on raw text: a regular expression over the text matches inside strings and
comments. Read a string's content with `readStringBody`, and look for comments in `source.tokens`. A helper that two
checks of one contract share lives beside them in `assets/checks/`, such as `read-revision.mjs` in
`python-alembic-migrations`; a helper several contracts need belongs in `lib/`.

## Writing Python cases

- Every case is a tree under `assets/cases/<clause-id>/<case-name>/`, with real paths such as `src/orders.py`,
  `tests/test_orders.py` or `migrations/versions/<id>_<slug>.py`. The tree is the whole scope, so put in it every file
  the clause needs: a test file for a testing clause, the model the running code maps for a migration clause.
- Keep each tree to one or two short files that would pass a review apart from the one thing the case shows. Use
  keyword-only parameters, type annotations and docstrings, so a case does not trip other clauses by accident.
- A `good` case and its `rewrite` do the same thing in two forms. Make the rewrite the form a naive check gets wrong:
  an alias, a nested function, a docstring, a name that only looks like the target, a string that holds the keyword.
- A `bug` case breaks the sentence once, plainly, and its `why` says how. Give a script clause two bugs that reach the
  violation by different roads, such as a direct call and an aliased import.
- For a reading clause, the bug must be a real violation a careful reader sees in the tree alone, and the rewrite must
  keep the good case's behavior.
- Write the cases file in canonical form: keys sorted, two-space indent, a final newline. The tests reject anything
  else.

## Checking your work

From this folder, `node --test tests/*.test.mjs` runs every check of every finished contract three times on each of its
cases, and checks the shape of every contract. A contract counts as finished once it has an `assets/cases/` folder, and
must then be complete: a cases file with a `good`, a `bug` and a `rewrite` for every clause, the check file that each
`Check:` line names, and no file under `assets/` that no clause uses. The test prints how many contracts are not
finished yet. From `workspaces/core`, `cargo test -p tenet-packs --locked` proves the crate embeds and syncs the pack.

To finish a contract, write its checks under the names its `Check:` lines already give, then its cases. If a script
clause cannot be decided reliably from tokens and statements, drop its `Check:` line so that it is settled by reading,
and say why in the clause prose: a wrong script is worse than a reading.
