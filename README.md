# Tenet 1.2.0

Tenet is a check-only semantic linter and PR reviewer. It shows where a change
belongs, checks it against repository contracts and explains findings with
evidence. You make the edits.

## Build

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise run build
./workspaces/core/bin/tenet --version
```

The standalone executable is `workspaces/core/bin/tenet`.
Copy it onto your PATH to use the commands below.

## Use

| Command | Purpose |
| --- | --- |
| `tenet status src/providers/mail.ts` | Check placement before creating a file. |
| `tenet check` | Verify your changes. |
| `tenet check --all --reshape` | Preview architecture changes in dependency order. |
| `tenet check --all --mechanical --json` | Check the whole repository without model calls. |
| `tenet ask "$finding"` | Explain a finding using the reference printed by a check. |
| `tenet sync --dry-run` | Preview adoption of built-in standards. |

Run `tenet sync` to adopt the selected standards and review `tenet.toml` in Git.
Project-native checks require their corresponding tools. Semantic review
requires a configured model provider.

## Adopting 1.2

Keep `version = 1` in `tenet.toml` and the `@1` pack IDs. Start with
`tenet sync --dry-run --json` to review migration conflicts, unsupported
languages and size debt. Run `tenet status --strict` to catch missing
adoption, legacy policy and empty scopes. Check unmatched globs in the
health report. A contract’s `governs` patterns include the union of positive
matches, then subtract paths matched by patterns starting with `!`.

Use `[roles]` in TOML for explicit file roles, such as
`test = ["integration/**/*.ts"]`. A file may match only one explicit role.
For a package map, set `topology: dependencies.json` in the owning contract’s
front matter. The path is relative to the contract’s workspace.

The default production limits are 300 lines per file and 50 per function.
A root owner can record a `ceiling_ratchet` in `.contracts/decisions.yaml`.
Review the [authority and history requirements](.contracts/product/CONTRACT.md)
before adopting debt. New code keeps the strict limits. A committed reduction
lowers the allowance.

## Automation

`tenet check --all --mechanical --json` writes one `tenet.check/2` report.
Read `causes` for shared gaps and `advisories` for scope issues or adopted debt.
Progress goes to stderr. Use `--include-excluded` to expand grouped semantic
exclusions. Invalid JSON-mode requests produce `tenet.error/1` with exit 3.

During migration, `tenet check --all --mechanical --head-only` assesses the
working tree and records the missing comparison as unverified.
`tenet status --run "$run" --json --no-replay-exit` returns zero on successful
retrieval and preserves the saved verdict. Omit the flag to replay its exit code.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | All requested checks completed without violations. |
| `1` | Tenet confirmed a violation, even if some checks remain unverified. |
| `2` | Verification is incomplete and Tenet confirmed no violations. |
| `3` | Invalid arguments, invalid configuration or an operational failure. |
| `130` | The caller cancelled the operation. |

A blocked sync or failed strict status validation also returns 1.

## Local state and tracing

Keep the disposable `.tenet/` directory out of Git. Tenet indexes runs in
`.tenet/index.sqlite` and stores evidence in `objects/`, sealed reports in
`runs/<id>/` and generated advice in `playbook.md` under the same directory.
Deleting it clears caches and history, including evidence for follow-up questions.
A fresh check can rebuild state from the repository.

Checks write up to 64 KiB of local spans to `.tenet/runs/<id>/traces.jsonl`.
Use `check --trace` for up to 8 MiB of detail. Set
`OTEL_EXPORTER_OTLP_ENDPOINT` to export telemetry. With the endpoint unset,
tracing makes no network requests.

## Development

Run `mise run check` for the full verification suite.

[Contracts](.contracts/index.md) ·
[License](LICENSE)
