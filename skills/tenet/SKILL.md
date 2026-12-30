---
name: tenet
description: Check a diff against the repository’s contracts and resolve findings before landing.
---

# Tenet

1. Use the supplied rule titles or run `tenet rules <path>`.
   Skip reading `.contracts/` up front. Tenet checks the full rules for you.
2. Identify what should change for the caller. Use an existing test if it covers that case.
3. Fix known failures. Start `tenet` alongside the remaining checks. Keep the diff unchanged.
   If the project runs both together, use that command once.
4. Read the report. If the whole diff and your checks pass, finish.
   Before editing again, identify the failure or unmet requirement.

## Check the scope

`tenet` reviews the diff from the merge base with the main branch, including uncommitted work.
Keep temporary tests outside the checkout. Reuse passing tests while their inputs match.

Read `.tenet/issues.txt` if named. Check accepted reasons and verify uncovered files yourself.
A reply keeps the previous scope, including `--all`. A whole-diff pass from `tenet reply` counts.
After a filtered review, run `tenet` on the whole diff. Review any later edits.
Skip a second manual review of the same rules.

When several agents contribute, have one integrator review the assembled diff.
Share the summary, accepted reasons and check results. In `since main@1b96c24`,
`1b96c24` identifies the merge base. Reuse the review only if that commit, the scope
and the reviewed tree still match.

## If something fails

- **A test fails.** Run the failing case alone. Check the expected result against the request.
  Compare unchanged behavior with the original code. Fix real failures even if Tenet passed.
- **Open issues (exit 1).** Compare “Done when” with the request. Reproduce the reported case
  and check the closest case that should still work. Open the contract if you need an exception.
  Fix related failures together. Rerun `tenet` once alongside those checks and the original test.
- **Question, correction or exception.** Use `tenet reply` instead. It checks edits too. Give the issue
  number and evidence. For example, `tenet reply "In 1, the worker already retries failed jobs."`
  Test conflicting advice before reversing a fix. Reply again only with new evidence.
  Leave unresolved decisions open for the owner.
- **No verdict (exit 2).** If no contract applies, check `tenet rules <path>` and report the
  gap. Stop there. Retrying the same change won't add coverage. For an interruption, fix
  the cause and resume with the printed command. For a spending limit, use an approved
  increase or ask the owner.

## Before landing

After committing, compare the reported tree ID with the start of `git rev-parse HEAD^{tree}`.
Review again if they differ. Include the summary and accepted reasons in the PR, especially
any Tenet could not verify.

Set `OPENROUTER_API_KEY` for live access. Only `--help` and `--version` work without it.
Use `tenet init` for starter contracts, `tenet serve` to inspect runs and
[write-contracts](../write-contracts/SKILL.md) for recurring misses.
