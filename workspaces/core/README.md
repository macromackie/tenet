# Tenet core

Run `mise exec -- bun install --frozen-lockfile` at the repository root, then `mise run build`.
The standalone executable at `workspaces/core/bin/tenet` supports `--help` and `--version`.
Unsupported invocations exit with code 3.

`mise run check` validates the workspace, compiles the [report schemas](schemas/), builds the
binary and measures warm help startup. The [engineering contract](../../.contracts/engineering/CONTRACT.md)
lists the direct imports allowed between modules. The [package exports](package.json) list each
module’s public entry point.
