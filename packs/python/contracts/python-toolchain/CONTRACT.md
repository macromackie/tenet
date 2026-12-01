---
name: python-toolchain
description: Python projects commit lockfiles, run strict lint and scripts through uv, and suppress findings with a reason.
governs:
  - "**/pyproject.toml"
  - "**/ruff.toml"
  - "**/.ruff.toml"
  - "**/*.py"
---

# Toolchain

A project that pins its dependencies, lints everything and says why each finding is silenced builds the same way on
every machine. These clauses fix the files and comments that make that true.

## Every `pyproject.toml` with dependencies has a `uv.lock`, `poetry.lock` or `Pipfile.lock` committed beside it or in a parent folder.

Pack.

Without a lockfile, each install resolves the newest versions, so two machines run different code from the same commit.

Check: `node {assets}/checks/lockfile.mjs {scope}`

## The `ruff` configuration selects every rule with `select = ["ALL"]`, and each rule in `ignore` has a reason comment.

Pack.

Selecting every rule means a new rule applies when ruff adds it, and each ignore records a decision someone can revisit.
A reason is a comment on the line of the entry or the line above.

Check: `node {assets}/checks/ruff-select.mjs {scope}`

## A `# noqa` or `# type: ignore` comment names the rule codes it silences and gives a reason.

Pack.

A bare suppression silences every rule on the line, including ones added later. Write `# noqa: S603 -- the command is
fixed` or `# type: ignore[attr-defined] -- the stub lacks it`.

Check: `node {assets}/checks/suppression-reason.mjs {scope}`

## No suppression silences a whole file, such as `# ruff: noqa` or `# flake8: noqa`.

Pack.

A file-wide suppression hides every finding in every later change to the file. Silence the line that needs it.

Check: `node {assets}/checks/file-suppression.mjs {scope}`

## An executable Python script starts with `#!/usr/bin/env -S uv run --script` and has a PEP 723 `# /// script` metadata block.

Pack.

The shebang and the metadata block let `./script.py` install its own dependencies and run, with no environment set up
first. A script is a `.py` file that starts with `#!`.

Check: `node {assets}/checks/script-header.mjs {scope}`

## An executable file holds only imports, declarations and at most one final statement that runs its main program, optionally under `if __name__ == "__main__":`.

Pack.

Work at the top level runs on import, so the file cannot be imported by a test. Put it in `main()` and call that once at
the end.

Check: `node {assets}/checks/script-body.mjs {scope}`
