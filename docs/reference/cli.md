# Tenet command line

<!-- Generated from src/cli/model/model.mts. Rewrite it with TENET_BLESS=1 bun test test/cli/reference.test.mts. -->

An agent needs four sentences: read the contracts for the files you touch, ask the keeper when you are unsure, add a clause when you add behavior, and stop only at exit 0.

| Command                                    | What it does                                                                                                                         | Who works                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `tenet [flags]`                            | Shows the map and what needs you.                                                                                                    | Nobody                      |
| `tenet scan [flags] [path]...`             | Sorts code into pieces, drafts contracts, appoints and examines keepers, syncs the pack, and reports violations and proposed splits. | Lead, examiner, keepers     |
| `tenet check [flags] [target]...`          | Asks every keeper whose code changed whether its contract still holds.                                                               | Scripts first, then keepers |
| `tenet fix [flags] [target]`               | Repairs violated clauses with patches that every affected keeper accepts.                                                            | Lead, keepers               |
| `tenet review [flags] [question] [answer]` | Walks the open questions one at a time, or answers one.                                                                              | Nobody                      |
| `tenet require [flags] <sentence> [path]`  | Adds a stated clause to the right contract, or starts a new contract.                                                                | Lead, keeper                |
| `tenet ask [flags] <contract> [question]`  | Talks to a keeper. With no question, the keeper explains the state of its contract.                                                  | Keeper                      |
| `tenet improve [flags] [path]...`          | Runs the whole loop on the weakest piece first, within a budget.                                                                     | Lead, examiner, keepers     |

## Flags

Every command accepts every flag.

| Flag                     | What it does                                                                  |
| ------------------------ | ----------------------------------------------------------------------------- |
| `--all`                  | Cover the whole repository, not only what changed.                            |
| `--json`                 | Print the report as one JSON document.                                        |
| `--budget <dollars>`     | Spend at most this many dollars on models in this command.                    |
| `--time-limit <seconds>` | Stop starting new work after this many seconds and finish what is in flight.  |
| `--private`              | Keep every Tenet file under the state directory and leave the tree untouched. |
| `--help`                 | Print help.                                                                   |
| `--version`              | Print the version.                                                            |

## Exit codes

| Code | Meaning                                                 |
| ---- | ------------------------------------------------------- |
| 0    | Every clause holds and no question is open.             |
| 1    | A clause is violated.                                   |
| 2    | A clause is unverified or a question is open.           |
| 3    | Tenet itself failed.                                    |
| 130  | The command was interrupted. What was finished is kept. |

## `tenet`

Shows the map and what needs you.

```text
tenet [flags]
```

Who works: Nobody.

```sh
# See the map of the project and what needs you.
tenet
# Read the same map as one JSON document.
tenet --json
```

## `tenet scan`

Sorts code into pieces, drafts contracts, appoints and examines keepers, syncs the pack, and reports violations and proposed splits.

```text
tenet scan [flags] [path]...
```

Who works: Lead, examiner, keepers.

| Argument    | What it is                          |
| ----------- | ----------------------------------- |
| `[path]...` | Scan only the code under this path. |

```sh
# Draft contracts for the whole project and examine their keepers.
tenet scan
# Scan one folder.
tenet scan packages/api
```

## `tenet check`

Asks every keeper whose code changed whether its contract still holds.

```text
tenet check [flags] [target]...
```

Who works: Scripts first, then keepers.

| Argument      | What it is                                                                           |
| ------------- | ------------------------------------------------------------------------------------ |
| `[target]...` | A path, to check only the contracts that govern a file under it, or a contract name. |

```sh
# Check the contracts whose code changed.
tenet check
# Check every contract.
tenet check --all
# Check one contract.
tenet check refunds
```

## `tenet fix`

Repairs violated clauses with patches that every affected keeper accepts.

```text
tenet fix [flags] [target]
```

Who works: Lead, keepers.

| Argument   | What it is                          |
| ---------- | ----------------------------------- |
| `[target]` | The contract or the path to repair. |

```sh
# Repair every violated clause.
tenet fix
# Repair one contract.
tenet fix api-timeouts
```

## `tenet review`

Walks the open questions one at a time, or answers one.

```text
tenet review [flags] [question] [answer]
```

Who works: Nobody.

| Argument     | What it is                        |
| ------------ | --------------------------------- |
| `[question]` | The id of the question to answer. |
| `[answer]`   | The key of the option to choose.  |

```sh
# Walk the open questions one at a time.
tenet review
# Answer one question without a prompt.
tenet review q-3fa9c1d2 y
# List the open questions.
tenet review --json
```

## `tenet require`

Adds a stated clause to the right contract, or starts a new contract.

```text
tenet require [flags] <sentence> [path]
```

Who works: Lead, keeper.

| Argument     | What it is                                           |
| ------------ | ---------------------------------------------------- |
| `<sentence>` | The clause: one sentence that ends with a full stop. |
| `[path]`     | The code the clause is about.                        |

```sh
# State a clause for the billing code.
tenet require "A refund never exceeds its charge." packages/billing
```

## `tenet ask`

Talks to a keeper. With no question, the keeper explains the state of its contract.

```text
tenet ask [flags] <contract> [question]
```

Who works: Keeper.

| Argument     | What it is                                                                    |
| ------------ | ----------------------------------------------------------------------------- |
| `<contract>` | The contract whose keeper answers.                                            |
| `[question]` | What to ask. With no question, the keeper explains the state of its contract. |

```sh
# Ask before you write the code.
tenet ask refunds "Can I round refunds to the nearest cent?"
# Hear the state of a contract.
tenet ask refunds
```

## `tenet improve`

Runs the whole loop on the weakest piece first, within a budget.

```text
tenet improve [flags] [path]...
```

Who works: Lead, examiner, keepers.

| Argument    | What it is                             |
| ----------- | -------------------------------------- |
| `[path]...` | Improve only the code under this path. |

```sh
# Improve the weakest pieces for at most five dollars.
tenet improve --budget 5
```
