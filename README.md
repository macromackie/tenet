# Tenet 1.0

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

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | All requested checks completed without violations. |
| `1` | Tenet confirmed a violation, even if some checks remain unverified. |
| `2` | Verification is incomplete and Tenet confirmed no violations. |
| `3` | Invalid arguments, invalid configuration or an operational failure. |
| `130` | The caller cancelled the operation. |

## Local state and tracing

Keep the disposable `.tenet/` directory out of Git. Tenet indexes runs in
`.tenet/index.sqlite` and stores evidence in `objects/`, sealed reports in
`runs/<id>/` and generated advice in `playbook.md` under the same directory.
Deleting it clears caches and history, including evidence for follow-up questions.
A fresh check can rebuild state from the repository.

Checks write local span traces to `.tenet/runs/<id>/traces.jsonl`. Set
`OTEL_EXPORTER_OTLP_ENDPOINT` to export telemetry. With the endpoint unset,
tracing makes no network requests.

## Development

Run `mise run check` for the full verification suite.

[Contracts](.contracts/index.md) ·
[License](LICENSE)
