---
name: tenet
description: Check a diff against the repository’s contracts and resolve findings before landing.
---

# Tenet

1. Use the supplied rules. If you have none, run `tenet rules src/mail` for your paths.
   Open examples only to settle a specific question.
2. Make the change and fix known failures. Start `tenet` when the diff is ready.
3. While it runs, check what callers see. Keep the diff unchanged. Write temporary tests
   outside the checkout. Reuse results for unchanged inputs.
4. Read the full report. When the whole diff passes and your checks agree, finish.
   A full pass from `tenet reply` counts. Review new edits.

## If something fails

- **A test fails.** Check the expectation against the request and original behavior.
  Fix real failures even if Tenet passed.
- **Interrupted review.** Resume with the printed command before editing.
- **Open issues (exit 1).** Try the input or check the design rule. Compare “Done when”
  with the request. Fix related issues together. Run `tenet` once alongside affected tests.
- **Question, correction or exception.** Use `tenet reply` instead. It checks edits too.
  Give the issue number and evidence.
  `tenet reply "In 1, the worker retries failed jobs. Should the sender retry too?"`
- **Conflicting advice.** Test the disputed case before reversing a fix. Reply again only
  with new evidence. Leave unresolved decisions open for the owner.
- **No verdict (exit 2).** Follow the printed instructions to restore access or check coverage.

## Before landing

Read `.tenet/issues.txt` if named. Check the scope and accepted reasons.
Verify uncovered files yourself. Skip a second manual review of the same rules.

`tenet` reviews the diff from the merge base with the main branch, including uncommitted
work. A reply keeps the previous scope, including `--all`. After a filtered review, run
`tenet` on the whole diff and wait for a pass.

After committing, compare the reported tree ID with the start of `git rev-parse HEAD^{tree}`.
Review again if they differ. Include the summary and accepted reasons in the PR, especially
any Tenet could not verify.

Set `OPENROUTER_API_KEY` for live access. Only `--help` and `--version` work without it.
Use `tenet init` for starter contracts, `tenet serve` to inspect runs and
[write-contracts](../write-contracts/SKILL.md) for recurring misses.
