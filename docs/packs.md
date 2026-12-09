# Packs

A pack is a set of language contracts bundled inside the `tenet` binary. Sync needs no network, and synced `.contracts/` files remain plain Markdown any agent can read. See [Philosophy](./philosophy.md).

```text
┌─────────────┐   ┌────────────┐   ┌────────────────────┐
│ binary pack │──▶│ tenet scan │──▶│ .contracts/<pack>/ │
│  (built in) │   │  one-way   │   └─────────┬──────────┘
└─────────────┘   └────────────┘             │
                         ┌───────────────────┤
                         ▼                   ▼
              ┌────────────────────┐ ┌──────────────────┐
              │     untouched      │ │      edited      │
              │    auto-updates    │ │   project owns   │
              └────────────────────┘ └──────────────────┘
```

## Built-in packs

Every shipped clause passed its gate exam against planted bugs. Unexamined clauses stay in `held/` and never sync.

| Pack           | Detects                                     | Contracts |
| -------------- | ------------------------------------------- | --------- |
| `typescript@1` | `*.ts`, `*.tsx`, `*.mts`, `*.cts`           | 29        |
| `python@1`     | `*.py`, `pyproject.toml`, `ruff.toml`       | 21        |
| `rust@1`       | `*.rs`, `Cargo.toml`, `rust-toolchain.toml` | 20        |

## Configuration and overrides

Edit a synced `CONTRACT.md` to take ownership; sync stops overwriting it and treats its clauses as stated. Stated clauses outrank pack clauses, and `[fixed]` entries in `tenet.toml` act as stated contracts.

```toml
[pack]
use = ["typescript@1", "python@1"]

[[pack.exempt]]
path = "tools/vendored/**"
reason = "Vendored release copies."

[[pack.exempt]]
contract = "python-naming"
path = "src/wire.py"
reason = "Matches wire protocol field names."
```
