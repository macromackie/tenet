# Commands

Tenet is a home screen and seven verbs with no aliases. Read [Philosophy](./philosophy.md) for the verification ladder, canonical convergence, and factoring principles behind these commands.

An agent follows four rules:

- Read the contracts for the files you touch.
- Ask the keeper when you are unsure.
- Add a clause when you add behavior.
- Stop only at exit 0.

| Command                             | What it does                                                         |
| ----------------------------------- | -------------------------------------------------------------------- |
| `tenet`                             | Shows the map and what needs you.                                    |
| `tenet scan [path]`                 | Drafts contracts, appoints and examines keepers, syncs packs.        |
| `tenet check [path]`                | Asks every keeper whose code changed whether its contract holds.     |
| `tenet fix [contract or path]`      | Repairs violated clauses with patches every affected keeper accepts. |
| `tenet review [question] [answer]`  | Walks the open questions, or answers one.                            |
| `tenet require "sentence" [path]`   | Adds a stated clause, or starts a contract.                          |
| `tenet ask <contract> ["question"]` | Talks to a keeper.                                                   |
| `tenet improve [path]`              | Runs the whole loop on the weakest piece first, within a budget.     |

The project root is the nearest folder at or above where you run Tenet that holds `tenet.toml`, else the git top level, else the working directory.

## Home screen

`tenet` with no arguments calls no model and changes no file.

<!-- Screen copied from workspaces/core/test/fixtures/golden/home.txt -->

```text
my-app   38 contracts   catches 81% of planted bugs   74% settled by script

  packages/billing/    function   ██████████   all hold
  packages/api/        boundary   ███████░░░   2 violated
  packages/importer/   mixed      ██░░░░░░░░   split proposed

  3 questions need you.   Next: tenet review
```

## Verbs

**scan** drafts and examines. It also syncs packs before it starts. With no `tenet.toml`, it writes one.

A scan runs the checks of every clause that has a current, passed exam on the code as it is. It calls no model for that.

A check that ends with an error, or exits 1 and its keeper finds at fault, is repaired. Tenet drops the clause's exam, and its keeper writes a new check and sits the exam again in the same scan. A clause whose keeper says the code breaks it is reported violated, as `tenet check` reports it.

A scan also examines again every clause whose exam failed or whose receipt entry is not current. The keeper of a failed exam is told the case it failed, then writes new checks and sits the exam again. A clause whose check or cases changed after its exam sits the exam on its listed checks first, and its keeper writes new checks only if that exam fails. A clause with a current, passed exam is left alone.

A scan spends its budget on whole clauses. It starts their exams in contract order, and in document order within a contract. It starts another only while the budget left covers the exams under way and that one, at what each finished exam cost so far. A clause the budget did not reach is unverified with reason `budget`, and the next scan examines it.

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/scan.txt (first lines) -->

```text
my-app   1 contract   catches 78% of planted bugs   67% settled by script

  packages/billing/src/refunds/    function   ███░░░░░░░   1 violated
  packages/billing/src/export.ts   mixed      ░░░░░░░░░░   split proposed
  packages/legacy/                 exempt                  Generated client.
```

**check** reuses a cached verdict while the clause, its receipt entry, its governed files and the deciding model are unchanged. A path narrows it, and a contract name selects one contract.

<!-- Screen copied from workspaces/core/test/fixtures/golden/check-holds.txt -->

```text
12 clauses: 12 hold   75% by script   4 cached   $0   640ms
```

**fix** applies a patch only when the file it was made from is unchanged. A changed file is skipped and reported.

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/fix.txt (first lines) -->

```text
fixed  refunds: A refund never exceeds its charge.

  applied   packages/billing/src/refunds/refund.ts
  created   packages/billing/src/refunds/cap.ts
  skipped   packages/billing/src/ledger.ts           changed since the patch was made
  accepted  by refunds, fixed-suite
```

**review** walks the open questions on a terminal. `tenet review <question id> <key>` answers one without a prompt, and `tenet review --json` lists them.

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/review-question.txt (last lines) -->

```text
  [s] skip

  Answer one without a prompt.   Next: tenet review q-3fa9c1d2 y
```

**require** adds a stated clause. See [Contracts](./contracts.md#add-a-clause).

**ask** never changes a contract. See [Keepers](./keepers.md#ask-a-keeper).

**improve** works on the weakest piece first and stops at its budget. With `--time-limit`, it enters a soft wrap-up at 78% of the limit, stopping new pieces, clause exams, and reading exams so active pieces finish. At 95% of the limit, it triggers a hard stop and flushes the report.

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/improve.txt (first lines) -->

```text
  pieces visited   3
  clauses passed  14
  candidates       4
  bugs confirmed   2
  fixes kept       1
  spent           $1.84 of $2.00
```

## Flags

| Flag                     | Meaning                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| `--all`                  | Cover the whole repository, not only what changed.                           |
| `--json`                 | Print the report as one JSON document.                                       |
| `--budget`               | A ceiling in dollars for one command. It overrides `[budget] usd`.           |
| `--time-limit <seconds>` | Stop starting new work after this many seconds and finish what is in flight. |
| `--private`              | Keep every Tenet file under the state directory and leave the tree alone.    |

Every verb accepts every flag, beside `--help` and `--version`. `tenet fix` and `tenet improve` still change project source under `--private`.

## Exit codes

| Code | Meaning                                           |
| ---- | ------------------------------------------------- |
| 0    | Every clause holds.                               |
| 1    | A clause is violated.                             |
| 2    | A clause is unverified, or a question is open.    |
| 3    | Tenet itself failed.                              |
| 130  | The command was cancelled. Finished work is kept. |

When more than one applies, 3 wins over 1, and 1 over 2. `tenet` and `tenet ask` exit 0 unless Tenet failed.

## Output

The report goes to standard output. Progress and Tenet's own failures go to standard error. A failure prints one located message and exits 3.

<!-- Screen copied from workspaces/core/test/fixtures/golden/failure-worker.txt -->

```text
error  The sandbox could not start, so no check ran.
  code      sandbox_unavailable
  help      Install bubblewrap 0.7 or later, or run Tenet where Docker is available.
```

With `--json`, standard output holds exactly one JSON document, even after a failure. Its `schema` is `tenet.report/1`, keys are snake case, and absent optional values are omitted. When pipeline stages run, `summary.stages` records per-stage call counts, durations and errors across the 13 traced stages.

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/check-holds.json (last lines) -->

```json
  "schema": "tenet.report/1",
  "summary": {
    "by_reading": 3,
    "by_script": 9,
    "cached": 4,
    "cost_usd": 0.0,
    "duration_ms": 640,
    "holds": 12,
    "questions": 0,
    "unverified": 0,
    "violated": 0
  }
}
```

Color is used only when standard output is a terminal and `NO_COLOR` is unset.

## Environment variables

| Variable                                                         | Use                                                                                                                                                                        |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENROUTER_API_KEY`                                             | The model key. Without it, only script-settled clauses get verdicts.                                                                                                       |
| `OPENROUTER_BASE_URL`                                            | The provider URL. Default `https://openrouter.ai/api/v1`.                                                                                                                  |
| `TENET_KEEPER_MODEL`, `TENET_LEAD_MODEL`, `TENET_EXAMINER_MODEL` | Model ids. They beat `tenet.toml`, which beats the defaults.                                                                                                               |
| `TENET_STATE_DIR`                                                | The state directory. Default `.tenet/`.                                                                                                                                    |
| `TENET_SANDBOX`, `TENET_SANDBOX_IMAGE`                           | `TENET_SANDBOX=container` (or setting `TENET_SANDBOX_IMAGE`) runs checks in a warm Docker container pool with read-only dependency mounts and O(1) background trash reset. |
| `TENET_TRACE`                                                    | File path where Tenet writes a Chrome Trace / Perfetto timeline JSON covering the 13 Effect `Tracer` pipeline stages.                                                      |
| `TENET_COMMENT_FILE`                                             | Where `tenet check` writes the pull request Markdown.                                                                                                                      |
| `TENET_REPLAY`                                                   | A folder of recorded model turns. No network request is made.                                                                                                              |
| `NO_COLOR`                                                       | Turns color off.                                                                                                                                                           |
