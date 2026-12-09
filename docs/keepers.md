# Keepers

Each contract has one keeper agent that checks clauses, answers questions, and replaces reading with scripts. A keeper writes only under `assets/checks/` and `assets/notes.md`.

## The blind gate exam

A keeper verdict counts only after passing an exam written by a separate examiner model.

```text
           ┌──▶ Planted bugs        (must report violated) ──┐
┌────────┐ │                                                 ├──▶ assets/receipt.json
│ Keeper ├─┼──▶ Equivalent rewrites (0 false alarms)       ──┤
└────────┘ │                                                 │
           └──▶ Correct code        (must hold)            ──┘

  Script path:  runs once per case in sandbox  ──▶ offline checks ($0)
  Reading path: must pass 3/3 repeats per case ──▶ fallback with examiner confirm
```

## How keepers execute

- **Script-first execution.** Checks in `assets/checks/` run first on the [verification ladder](./philosophy.md#the-verification-ladder) inside a networkless sandbox. Exit `0` holds, exit `1` violates, and any other exit marks `check_error`.
- **Examined reading.** When no script settles a clause, the keeper reads code and a separate examiner confirms violations. Unexamined or stale clauses report `unverified` and never count as passes.
- **Unverified reasons.** Stale receipts (`receipt_stale`), missing exams (`not_examined`), failed exams (`exam_failed`), or broken checks (`check_error`) clear after `tenet scan`. Missing keys (`no_model`) or caps (`budget`) need configuration; `disagreement` and `behavior_changed` route to `tenet review`.

## Ask a keeper

Run `tenet ask <contract> "<question>"` before editing code. The keeper cites governing clauses and returns `yes`, `no`, or `depends` with `--json`. Asking is read-only and never modifies contracts or files.

## Settle questions

When a keeper hits ambiguity, a behavior change, or a split proposal, it writes an entry to `assets/questions.json`. Run `tenet review` to decide; Tenet records your answer under `## Answers` in `assets/notes.md` and re-examines changed clauses.
