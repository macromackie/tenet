---
name: tenet
description: Check a diff against the repository’s contracts and resolve findings before landing.
---

# Tenet

1. Use the supplied rule titles or run `tenet rules <path>`.
   Skip reading `.contracts/` up front. Tenet checks the full rules for you.
2. Identify what should change for the caller. Use an existing test if it covers that case.
3. Fix known failures. Start `tenet` alongside the remaining checks. Keep the diff unchanged.
4. Read the report. If the whole diff and your checks pass, finish.
   Before editing again, identify the failure or unmet requirement.

## If something fails

- **Unclear rule.** Open the listed file for its examples and exceptions.
- **A test fails.** Try the failing case on its own. What did the request change?
  For behavior that should stay the same, compare with the original code.
  Fix real failures even if Tenet passed.
- **Interrupted review.** Check the key, budget or model permissions if OpenRouter denied access.
  If you hit a limit, use an approved increase or ask the owner. Resume with the printed command.
- **Open issues (exit 1).** Compare “Done when” with the request. Fix related issues
  together. Run `tenet` once while you check both the original case and the reported one.
- **Question, correction or exception.** Use `tenet reply` instead. It checks edits too.
  Give the issue number and evidence.
  `tenet reply "In 1, the worker retries failed jobs. Should the sender retry too?"`
- **Conflicting advice.** Test the disputed case before reversing a fix. Reply again only
  with new evidence. Leave unresolved decisions open for the owner.
- **No verdict (exit 2).** Follow the printed instructions to restore access or check coverage.

## Before landing

Keep temporary tests outside the checkout. Reuse passing results for unchanged inputs.
Skip a second manual review of the same rules.
Read `.tenet/issues.txt` if named. Check the scope and accepted reasons.
Verify uncovered files yourself. A full pass from `tenet reply` counts. Review new edits.

`tenet` reviews the diff from the merge base with the main branch, including uncommitted
work. A reply keeps the previous scope, including `--all`. After a filtered review, run
`tenet` on the whole diff and wait for a pass.

After committing, compare the reported tree ID with the start of `git rev-parse HEAD^{tree}`.
Review again if they differ. Include the summary and accepted reasons in the PR, especially
any Tenet could not verify.

Set `OPENROUTER_API_KEY` for live access. Only `--help` and `--version` work without it.
Use `tenet init` for starter contracts, `tenet serve` to inspect runs and
[write-contracts](../write-contracts/SKILL.md) for recurring misses.
