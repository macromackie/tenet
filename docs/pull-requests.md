# Pull requests

`tenet check` compares your branch against the pull request base commit and checks only contracts whose governed files changed.

```text
┌─────────┐   ┌────────────────────┐   ┌───────────────────┐
│ PR diff │──▶│ affected contracts │──▶│ sandboxed scripts │
└─────────┘   └────────────────────┘   └─────────┬─────────┘
                                                 │
          ┌──────────────────────────────────────┘
          ▼
┌────────────────────┐   ┌────────────────┐
│ keepers (if needed)│──▶│ exit 0 / 1 / 2 │
│  reading fallback  │   │ pass/fail/ask  │
└────────────────────┘   └────────────────┘
```

## GitHub Actions workflow

Install `tenet` as shown in [Start](./README.md), fetch full history for the merge base, and cache `.tenet/` across runs.

```yaml
jobs:
  tenet:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/cache@v4
        with:
          path: .tenet
          key: tenet-${{ runner.os }}-${{ hashFiles('**/.contracts/**') }}
          restore-keys: tenet-${{ runner.os }}-
      - run: tenet check --budget 1
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
```

## Gate behavior

- **Exit codes**: `0` merges, `1` blocks on a violated clause, and `2` flags an unverified clause or open question for `tenet review`. See [Commands](./commands.md).
- **Budget caps**: `--budget 1` caps model spend at one dollar per run and marks remaining clauses unverified instead of overspending.
- **Zero-model mode**: Omit `OPENROUTER_API_KEY` to run sandboxed scripts alone; script-settled clauses return verdicts while reading clauses report `no_model`.
