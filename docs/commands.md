# Commands

Tenet has one status screen and seven verbs. See [Philosophy](./philosophy.md), [Contracts](./contracts.md), and [Keepers](./keepers.md).

```text
┌──────────┐  ┌──────────────────────────┐  ┌─────────────┐
│  tenet   │─▶│ scan │ require │ improve │─▶│ tenet check │
│ ██░░ map │  │   draft, sync, examine   │  │  diff gate  │
└──────────┘  └──────────────────────────┘  └──────┬──────┘
                                                   │
                        ┌──────────────────────────┤
                        ▼                          ▼
               ┌──────────────────┐       ┌────────────────┐
               │    tenet fix     │       │ review │  ask  │
               │ patch violations │       │ answer │ query │
               └──────────────────┘       └────────────────┘
```

## Verbs

| Command             | Purpose                          | Model    |
| ------------------- | -------------------------------- | -------- |
| `tenet`             | Show status map and questions.   | No       |
| `tenet scan [path]` | Sync packs, draft, run exams.    | Yes      |
| `tenet check`       | Verify changed contracts.        | Optional |
| `tenet fix`         | Patch violations keepers accept. | Yes      |
| `tenet review`      | Walk or answer open questions.   | No       |
| `tenet require`     | Add stated clause or contract.   | Yes      |
| `tenet ask <name>`  | Query keeper without edits.      | Yes      |
| `tenet improve`     | Improve weakest piece first.     | Yes      |

## Flags

| Flag               | Effect                           |
| ------------------ | -------------------------------- |
| `--all`            | Check the entire repository.     |
| `--json`           | Emit one `tenet.report/1` JSON.  |
| `--budget <usd>`   | Cap model spend in dollars.      |
| `--time-limit <s>` | Stop new work at the time limit. |
| `--private`        | Keep state under `.tenet/` only. |

## Exit codes

Precedence: `3` > `1` > `2`.

| Code  | Meaning                        |
| ----- | ------------------------------ |
| `0`   | All clauses hold.              |
| `1`   | Clause violated.               |
| `2`   | Unverified or question open.   |
| `3`   | Tenet error.                   |
| `130` | Cancelled; finished work kept. |

## Environment variables

| Variable             | Purpose                                 |
| -------------------- | --------------------------------------- |
| `OPENROUTER_API_KEY` | Model key; omit for script-only checks. |
| `TENET_SANDBOX`      | Set `container` for Docker checks.      |
| `TENET_TRACE`        | Write 13-stage Chrome Trace JSON.       |
