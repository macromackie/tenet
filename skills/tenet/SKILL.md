---
name: tenet
description: Check code against .contracts/ with the tenet CLI, fix violations, ask a contract's keeper, and answer its questions. Use when changing code governed by .contracts or working with Tenet.
license: MIT
---

# Tenet

A contract is a folder `.contracts/<name>/CONTRACT.md` of clauses. Each contract has a keeper that checks, explains and answers for it. Read the contracts for the files you touch before you edit them. These commands need Tenet 0.50.0 or later.

- **Before editing**, when a rule is unclear, run `tenet ask <contract> "question"` instead of reading the code. It never changes a contract. A stated clause wins over your plan.
- **After editing**, run `tenet check --json`. Stop only at exit 0. Exit 1 means a clause is violated. Exit 2 means a clause is unverified or a question is open. Exit 3 means Tenet itself failed. Exit 130 means the command was cancelled and finished work is kept.
- **A violation** has a `path` and `line`, what was `observed` against what was `expected`, its `source`, and often a verified `fix`. Fix the code at that span, then run `tenet check` again. `tenet fix <contract>` applies the patch.
- **An unverified clause** carries a `reason`. `receipt_stale`, `not_examined` and `exam_failed` need `tenet scan`. `no_model` needs `OPENROUTER_API_KEY`. `budget` needs a larger `--budget`.
- **A question** is a decision for a person. Run `tenet review --json` to list them. Answer one with `tenet review <id> <key>` only when the person told you the intent. Otherwise report it and leave it open.
- **New behavior** gets a clause. Run `tenet require "One sentence that ends with a full stop." <path>`.
- **Never** edit `receipt.json`, anything under `assets/cases/`, or a stated clause to get green. A stated clause changes only when a person says so.
- Do not edit `assets/checks/` to make a check pass. If a check is wrong, `tenet ask` its keeper and report it.
- Editing a synced pack contract (`pack:` in its front matter) makes it yours and stops pack updates. Report it instead, unless asked.
- Without a model key, scripts still give verdicts. Do not call a clause that is `unverified` a pass.
- `tenet` with no arguments shows the map and the next command. `tenet --help` lists the flags: `--all`, `--json`, `--budget`, `--time-limit`, `--private`.
