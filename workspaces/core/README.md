# Tenet core

Run `mise exec -- bun install --frozen-lockfile` at the repository root, then `mise run build`.
The standalone executable at `workspaces/core/bin/tenet` supports `--help` and `--version`.
Unsupported invocations exit with code 3.

`mise run check` validates the workspace, compiles the [report schemas](schemas/), builds the
binary and measures warm help startup. The [engineering contract](../../.contracts/engineering/CONTRACT.md)
lists the direct imports allowed between modules. The [package exports](package.json) list each
module’s public entry point.

## Review models

Set `TENET_COORDINATOR_MODEL` for checks and follow-up questions. It defaults to
`openai/gpt-6.1-terra:medium`. The single `TENET_WORKER_MODEL` setting replaces the
separate review and challenge settings. The old settings have no effect.

Workers default to `openai/gpt-6.1-terra:low`. Leave the setting unset or omit the effort
suffix to let the coordinator choose low, medium or high for each delegation when the model
supports it. An explicit suffix pins effort, even when it matches the default. For example,
`TENET_WORKER_MODEL=openrouter/openai/gpt-6.1-terra:low` keeps every worker at low.

The coordinator can investigate directly. A proposed behavioral failure needs a fresh worker
to corroborate the cause and occurrence using its own evidence. For whole-tree audits, one
tool-free worker assesses each eligible sampled criterion at the configured worker effort.
Missing or unsupported evidence leaves a gap. These ratings never change the checklist verdict.
