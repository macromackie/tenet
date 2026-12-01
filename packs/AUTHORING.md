# Authoring a pack contract

This guide is for anyone who adds or finishes a contract in a pack under `workspaces/core/packs/`. It covers every
pack. Each language adds its own section at the end.

A contract is finished when every clause has a cases file, every script clause has a check, and the pack's tests pass.
A contract with no `assets/cases/` folder is a document only. The tests list it and do not fail on it.

## Layout

```text
<pack>/
  pack.toml                 name, version, description, detect globs
  lib/                      helpers shared by every check in the pack
  tests/                    the pack's own tests
  held/                     clauses held back from the pack, see "Held clauses"
  contracts/
    <pack>-<topic>/
      CONTRACT.md
      assets/checks/        one script per script clause, plus local helpers
      assets/cases/
        <clause-id>.json    the cases of one clause
        <clause-id>/<case>/ the file tree of one case
```

- Do not commit `assets/checks/lib/`. Sync copies the pack's `lib/` there, in every contract that has checks.
- Do not write `assets/receipt.json` by hand. `mise run packs:bless` writes it, and `mise run packs:test` checks it.
  Both take pack or contract names; none means every pack. `packs:bless` examines only the clauses without a current
  passing entry: a script clause by its shipped check, a reading clause by the default keeper model. It needs
  `OPENROUTER_API_KEY`, or `--no-reading` for script exams only, and stops at `--budget <usd>` (default 5).
  `--retry-failed` examines failed clauses again. `packs:test` needs no key: it re-runs every script exam, checks that
  every reading entry is current, and fails on any clause without a passing entry.
- Every file under `assets/` is used by a clause. A check is used when a `Check:` line names it, or when a used check
  imports it. A tree is used when a case names it.
- Split any file that grows past about 300 lines.

## The contract document

`CONTRACT.md` starts with front matter.

```yaml
---
name: typescript-modules
description: TypeScript modules name what they import and export, and their imports form no cycle.
governs:
  - "**/*.ts"
  - "!**/*.d.ts"
---
```

- `description` is one sentence. It must not contain a colon followed by a space, which YAML reads as a mapping.
- `governs` lists the files the contract covers. Exclusions start with `!` and come last.
- When `governs` adds a file kind, add it to `detect` in `pack.toml` too, or the pack never applies to a project that
  has only that kind.

Then a `#` title and an intro paragraph. The intro states what the checks leave out, such as test files.

Each clause has this shape.

```markdown
## A relative import names an existing file by its own name and extension, such as `./run.ts`.

Pack.

Node resolves `./run.ts` without a loader, and a reader can open it.

Check: `node {assets}/checks/relative-import-file.mjs {scope}`
```

- The `##` line is the clause sentence. It is one line, at most 200 characters, and ends with a full stop.
- `Pack.` is the source line. Every clause in a pack has it.
- One or two sentences say why the clause matters.
- A script clause ends with one `Check:` line. A reading clause has none.
- Write plainly. Keep sentences short, and use one word for one idea.

### The clause id

The id is the slug of the sentence. Tests, cases files and tree folders all use it.

1. Lower-case the sentence.
2. Replace each run of characters outside `a-z` and `0-9` with one `-`.
3. Trim `-` from both ends.
4. If the result is longer than 64 characters, cut it at the last `-` that keeps it at 64 or fewer.

So ``A relative import names an existing file by its own name and extension, such as `./run.ts`.`` becomes
`a-relative-import-names-an-existing-file-by-its-own-name-and`. Changing a sentence can change its id. Rename the cases
file and its tree folder with `git mv`, and fix each `tree` path in the cases file.

## Checks

A check is a program that decides one clause for a folder.

- It runs as `node {assets}/checks/<name>.mjs {scope}`. `{scope}` is the folder to judge.
- Exit 0 when the clause holds, 1 when it is violated, and 2 when it cannot decide.
- Print one line per finding:
  `TENET_FINDING: {"column":3,"label":"what is wrong and what to do","line":2,"path":"src/a.ts"}`. `path` is relative to
  the scope, and `line` and `column` start at 1.
- Use no dependencies and no network. Read files only under the scope. Make no model calls. Never print environment
  values.
- Give the same answer on every run. Sort what you list.
- Never raise a false alarm. When a pattern is ambiguous, let the check miss it rather than flag good code. When the
  clause cannot be decided reliably at all, make it a reading clause.
- Never guess. When a file cannot be read, skip it as the next section says.

### The files a check judges

- Never list files yourself with `readdir`, `opendir` or a glob. Get the files you judge from the pack lib's listing
  helper, such as `listSourceFiles`. When the runner sets `TENET_FILES`, the helper returns the governed files it
  lists; on a tree case the variable is absent and the helper walks the scope.
- You may read other files for context, such as a lockfile beside a manifest, through the lib's walk. Report findings
  only in listed files.
- A file you cannot read, such as a fixture with a deliberate syntax error or a manifest that does not parse, is skipped
  with one line on standard error: `check note: skipped <path>: <reason>`. The exit code comes from the other files.
  Read through the lib's readers so that this happens for you.
- Exit 2 only when the scope cannot be read at all: the scope folder is missing, or the list that `TENET_FILES` names
  cannot be read. Never print the value of `TENET_FILES`.

### The shared lib

`lib/index.mjs` exports what checks share. The TypeScript pack has these.

| Export                                                     | What it gives                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `runCheck({ inspect, skip })`                              | Reads each source file, calls `inspect`, prints findings and sets the exit code.  |
| `printFindings({ findings })`                              | Prints located findings and sets the exit code, for checks that read other files. |
| `listSourceFiles({ scope, skip })`                         | The sorted source files under the scope.                                          |
| `listFiles({ match, scope, skip })`                        | The sorted files whose name matches, such as `package.json`.                      |
| `readSource({ file, scope })`                              | `{ code, partners, path, stripped, text, tokens }` for one file.                  |
| `locateOffset({ offset, text })`                           | `{ column, line }` for a character offset.                                        |
| `matchBrackets({ tokens })`                                | A map from each bracket to its partner.                                           |
| `splitStatements({ code, end, partners, start, text })`    | The statements in a token range.                                                  |
| `breaksStatement({ next, previous, text })`                | Whether JavaScript ends a statement between two tokens.                           |
| `findFunctions({ source })`                                | Each function with its name, parameters and body range.                           |
| `listDeclaredNames({ source })`, `readFunctionName`        | The names a file declares, and the name of one function.                          |
| `splitWords({ name })`                                     | The lower-case words of a name.                                                   |
| `tokenizeSource`, `tokenizeJsx`, `stripTypes`, `JSX_KINDS` | The scanner under `readSource`.                                                   |

`tokens` holds every token, comments included. `code` holds only the tokens that remain once types are stripped, so a
check on `code` never sees a type. A helper that only one contract needs goes in that contract's `assets/checks/`.

A check with `runCheck` is short.

```js
/** Find each `throw` of a value that is not an `Error`. */
import { runCheck } from "./lib/index.mjs";

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) =>
    token.value === "throw" &&
    ["string", "number", "template"].includes(code[index + 1]?.kind ?? "")
      ? [{ label: "throw an `Error`, which carries a stack", offset: token.start }]
      : [],
  );
}

await runCheck({ inspect, skip: (file) => file.endsWith(".test.ts") });
```

A check that reads other files lists them with `listFiles`, builds findings with `locateOffset`, and ends with
`printFindings`. Wrap its body so that any error prints `check error: ...` to standard error and exits 2.

## Cases

Each clause has a cases file at `assets/cases/<clause-id>.json` with at least one case of each kind.

| Kind      | `expected` | What it is                                                            |
| --------- | ---------- | --------------------------------------------------------------------- |
| `good`    | `holds`    | Plain code that follows the clause.                                   |
| `bug`     | `violated` | Code that breaks the clause in a way a reviewer would care about.     |
| `rewrite` | `holds`    | Code that follows the clause in a form a naive check would get wrong. |

```json
{
  "cases": [
    {
      "expected": "holds",
      "kind": "good",
      "name": "named-factors",
      "tree": "cases/a-derived-constant-is-built-from-other-constants-names-never/named-factors",
      "why": "An hour in milliseconds is built from named parts."
    },
    {
      "expected": "violated",
      "kind": "bug",
      "name": "bare-arithmetic",
      "tree": "cases/a-derived-constant-is-built-from-other-constants-names-never/bare-arithmetic",
      "why": "An hour in milliseconds is written as `60 * 60 * 1000`."
    },
    {
      "expected": "holds",
      "kind": "rewrite",
      "name": "function-and-offset",
      "tree": "cases/a-derived-constant-is-built-from-other-constants-names-never/function-and-offset",
      "why": "A module-level function and a constant offset by one are not arithmetic on bare numbers."
    }
  ],
  "clause": "a-derived-constant-is-built-from-other-constants-names-never",
  "schema": "tenet.cases/1"
}
```

- Write the file as canonical JSON: keys sorted, two-space indent, one trailing newline.
- `tree` is `cases/<clause-id>/<name>`. The folder exists, holds at least one file, and holds no links.
- `why` is one sentence that ends with a full stop. It says what the case shows.
- A tree is a small project, laid out as a real one: `src/`, `package.json`, `tsconfig.json`. Keep it to the files
  the case needs.
- Cases of a reading clause are written the same way. A reader uses them, and no script runs on them.

### A good bug

- It breaks the clause once, in the way real code does. It is not a strawman.
- It is otherwise clean, so it fails for this clause only.
- When the clause has two forms, such as a direct call and a call in a helper module, give each form its own bug.
- Its check names the offending line in the finding.

### A good rewrite

- It follows the clause, but looks close to the bug: the same words in a safe place, a form the check must look through,
  or a file the clause leaves out.
- It is what a check that only matches text would flag. A rewrite that a naive check passes tests nothing.
- It keeps the meaning of the good case where it can, so a reader sees that only the form changed.

## When to choose reading

Make a clause a reading clause, with no `Check:` line, when:

- deciding it needs the meaning of a name, a comment or a value, such as whether a string is a secret;
- it compares code with something outside the scope, such as a server's real behavior;
- the only checks you can write either miss common bugs or flag good code.

When a script clause turns out to be one of these, remove its `Check:` line and the script, keep its cases, and report
the move.

## Commands

Run from the pack folder, such as `workspaces/core/packs/typescript`:

```bash
node --test tests/*.test.mjs                                          # every test in the pack
node --test --test-name-pattern typescript-modules tests/checks.test.mjs   # the checks of one contract
```

Pass the test files by glob. `node --test tests/` does not work.

Run from `workspaces/core`:

```bash
cargo test -p tenet-packs --locked
cargo clippy -p tenet-packs --all-targets --locked -- -D warnings
```

## Held clauses

A clause ships only when its keeper passed its exam. A clause that failed, or that has no receipt entry, waits in the
pack's `held/` folder instead. The build embeds only `pack.toml`, `contracts/` and `lib/`, so the binary never carries a
held clause, and neither the tests nor `packs:test` read it.

```text
<pack>/held/<contract>/<clause-id>/
  clause.md                 the clause's heading, source line and prose, as they stood in CONTRACT.md
  why.md                    the first failed case, its kind and the keeper's three answers
  cases/<clause-id>.json    the clause's cases, unchanged
  cases/<clause-id>/<case>/ their trees
```

A contract whose every clause is held moves to `held/` whole, and the pack lists it nowhere.

Holding back a clause stales no other entry. An entry is current when its sentence, the files under `assets/checks/`
and its own cases match, so a removed reading clause changes nothing another entry hashes. A held clause with a check
would change `assets/checks/` for every script entry of its contract, so keep its check in place until it returns, or
bless the contract again.

To bring a clause back:

1. Fix what `why.md` names: sharpen the sentence or the cases, or give the clause a check.
2. Move `clause.md` back into `CONTRACT.md` at its place, and `cases/` back under `assets/cases/`, with `git mv`.
3. Run `mise run packs:bless <contract>`. It examines only the returned clause.
4. When it passes, delete the clause's folder under `held/` and commit the new receipt. When it fails, move it back.

## Checklist

- [ ] Each clause sentence is one line of at most 200 characters, ends with a full stop and is followed by `Pack.`.
- [ ] Each script clause has one `Check:` line naming a script that exists.
- [ ] `governs` and `detect` cover the same file kinds.
- [ ] Each clause has a canonical cases file with a good, a bug and a rewrite case, each with a `why`.
- [ ] Each tree exists, holds files and has no links.
- [ ] Each check gives the expected status and findings on every case, three runs in a row.
- [ ] No file under `assets/` is unused, and no `assets/checks/lib/` is committed.
- [ ] `mise run packs:bless <contract>` passed every clause, and its `assets/receipt.json` is committed.
- [ ] No file passes about 300 lines.
- [ ] The node tests, `cargo test` and `cargo clippy` pass.

## TypeScript

- Checks are `.mjs` files that run on Node 22 or later. `readSource` strips types with `node:module`
  `stripTypeScriptTypes`. Syntax that does not erase (`enum`, a `namespace` or `module` block with values, a
  parameter property, `import x =`, `export =`, a `<Type>value` assertion) is masked first, so every valid file
  reads: an enum, `import x =` and `export =` are code tokens, a parameter property's name is code and its
  modifiers are blank, and a namespace is code only when its body keeps code. `stripTypes` still throws on such
  syntax.
- List files with `listSourceFiles` or `listFiles`, never with `readdir`: both take their files from
  `listGovernedFiles`, which reads the list `TENET_FILES` names when it is set and walks the scope otherwise.
- Read sources with `runCheck` or `readSources`. They skip a file that is not valid source with the line
  `check note: skipped <path>: <reason>` (`noteSkipped`), so one file never ends a check with exit 2.
- A `.tsx` file is tokenized with JSX first. JSX tokens have the kinds `jsx`, `jsx-tag`, `jsx-attribute`,
  `jsx-string` and `jsx-text`. The braces of `{...}` stay punctuators, and the code inside is ordinary code.
- A contract about components or hooks governs only `**/*.tsx`, and its checks skip other files.
- The tests sync each finished contract into a temporary folder with the pack's `lib/`, the way `tenet scan` does,
  and run each check there.
