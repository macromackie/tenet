# Keepers

A keeper is the agent responsible for one contract. It runs on a small model with a saved conversation. Every contract has exactly one. Tenet appoints it when the contract is drafted, synced or required.

A keeper has five tools: read project files, run a command in the sandbox, write under `assets/checks/` and `assets/notes.md`, ask another keeper, and raise a question for a person. It can write nothing else.

## Four jobs

| Job      | What it does                                                                              |
| -------- | ----------------------------------------------------------------------------------------- |
| Check    | Looks at a change and says whether each clause still holds.                               |
| Answer   | Answers any question about its contract.                                                  |
| Sharpen  | Moves clauses off examined reading onto deterministic scripts on the verification ladder. |
| Maintain | Updates checks and notes when code moves or a clause changes.                             |

## Every check is a command

A check is a command, such as a test file the keeper wrote. It exits 0 when the clause holds and 1 when it is violated. Any other ending is an error. Checks run in a sandbox with no network, and what they write is discarded.

Scripts run first on the [verification ladder](./philosophy.md#the-verification-ladder). A clause settled by script holds when all its checks pass, and no model is called. A failing check marks the clause violated.

When a model key is set, Tenet wakes the keeper to explain a script failure. If the keeper finds the check at fault, the clause becomes unverified with `check_error` and the report prints the keeper's reason. Run `tenet scan` to repair the check. The keeper never turns a failing check into holds.

A model reads code only when no script settles the clause. A violation found by reading counts only after a second model, the examiner, confirms it.

## Three states

Every clause is `holds`, `violated` or `unverified`. Unverified means Tenet does not know, and says so with one reason.

<!-- Screen copied from workspaces/core/test/fixtures/golden/check-unverified.txt -->

```text
unverified  api-export: An empty input returns an empty export.
  why       the clause, a check or a case changed after the exam

unverified  api-export: Exports never include a deleted row.
  why       the keeper saw a violation that the second reader did not confirm

unverified  api-export: An export names the user who asked for it.
  why       a check ended with an error or hit a limit, or its keeper found it at fault
  at        packages/api-export/.contracts/api-export/CONTRACT.md:14   The check's stand-in user lacks the email that the export now reads.

4 clauses: 1 holds, 3 unverified   25% by script   $0.002   3.4s

  1 clause changed after its exam. 1 clause has a check that cannot be trusted on the code as it is.   Next: tenet scan
  1 question needs you.   Next: tenet review
```

In `--json` output the reason is one of these nine values.

| Reason             | Meaning                                                                   | What to do                                              |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------- |
| `not_examined`     | The clause has no exam yet.                                               | Run `tenet scan`.                                       |
| `exam_failed`      | The keeper failed the exam on this clause.                                | Make the sentence more specific, then run `tenet scan`. |
| `receipt_stale`    | The clause, a check file or the cases changed after the exam.             | Run `tenet scan`.                                       |
| `no_model`         | The clause needs reading and no model key is set.                         | Set `OPENROUTER_API_KEY`.                               |
| `budget`           | The budget was spent, or what was left could not cover this clause.       | Run again with a larger `--budget`.                     |
| `check_error`      | A check ended other than with 0 or 1, hit a limit, or was found at fault. | Run `tenet scan` to have the keeper repair the check.   |
| `keeper_error`     | The keeper could not finish, for example after a provider failure.        | Run the command again.                                  |
| `disagreement`     | The keeper reported a violation and the second reader did not confirm it. | Answer the question with `tenet review`.                |
| `behavior_changed` | An observed clause failed. A question asks if the change was intended.    | Answer the question with `tenet review`.                |

## The gate

A keeper's verdict on a clause counts only after the keeper passes an exam on that clause. The gate runs the exam. The examiner model writes the cases, and it is never the keeper's model, so a keeper never grades itself.

An exam has at least three cases. Correct code must hold. A planted bug must be violated, blocking weak checks that let regressions slip past. An equivalent rewrite of the same behavior must hold, blocking brittle checks tied to private implementation details or formatting.

A script runs once per case, stopping on round-1 screening so false-alarm scripts exit early and skip bug cases when no check survives. A keeper that decides by reading answers three times per case and must be right every time. Cases and confirmation repeats run in parallel and abort on the first wrong answer.

A check is kept only if it holds on every case that must hold. When a fixed test suite is set, a rewrite must pass it.

The exam sets how a clause is settled. A clause settled by script calls no model during checks. If only reading passes, the clause is settled by reading. If neither passes, the clause stays unverified.

The home screen reports two rates: the catch rate (share of planted bugs caught) and the script share (share of clauses settled by script).

## notes.md

`assets/notes.md` stores keeper memory, and you commit and review it beside the contract. It holds three optional sections:

- `## Scope`: local scope and exceptions.
- `## Answers`: answers you gave in `tenet review`, appended only by the CLI.
- `## Learned`: facts about the code that the keeper may rewrite.

## Ask a keeper

```sh
tenet ask refunds "Can I round refunds to the nearest cent instead of down?"
```

<!-- Screen copied from workspaces/core/test/fixtures/golden/ask.txt -->

```text
refunds

  No. A charge of 10.005 would refund 10.01, which breaks
  "A refund never exceeds its charge."
  @macromackie stated that clause on 2026-11-30, so only a person can change it.

  What would hold: round down, or cap the refund at the charge.
```

With `--json`, the answer has a verdict (`yes`, `no` or `depends`), the clauses and evidence it rests on, and a suggestion. With no question, the keeper explains the state of its contract. Asking never changes a contract, so ask before you write code.

## Questions

When a keeper is unsure, it raises a question. Open questions are in `assets/questions.json`. The kinds are `new_clause`, `failing_derived`, `behavior_change`, `split`, `disagreement`, `pack_update` and `unclear_bug`. Run `tenet review` to answer them.

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/review-question.txt (first question) -->

```text
1 of 3   packages/api/src/export.ts   asked by the keeper of api-export

  export() used to return [] for an empty input. It now throws EmptyInput.
  Nothing in the docs or tests says which is intended.

  [y] intended: update the clause
  [n] not intended: restore the old behavior
  [s] skip
```

An answer applies its effect to the contract, records the date, your git name, and the answer under `## Answers` in `notes.md`, and deletes the question. It is never asked again. If a clause changed and a model key is set, its keeper sits the exam again in the same command.
