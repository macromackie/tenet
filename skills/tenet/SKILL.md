---
name: tenet
description: Review a change against the contracts of its codebase before landing it, and answer what the reviewers find. Use before committing or opening a pull request in a repository that has a .contracts folder.
---

# Tenet

The owner chooses the rules. Tenet checks the change against them. You choose the fix and verify the
original request, even after a pass.

Every command except `--help` and `--version` requires a valid `OPENROUTER_API_KEY` and a connection
to OpenRouter. If the owner wants starter contracts, `tenet init` adds six without overwriting existing
files. Read `tenet rules <path>` before editing.

## Review a change

1. Fix known mistakes first. Before committing, run `tenet` alongside any remaining checks that
   leave the reviewed files unchanged. Allow two minutes. Tenet reviews the whole diff from the
   merge base with the main branch, including uncommitted work.
2. Before reading the verdict, check the request and a nearby working case at the public entry
   point. Reuse passing results when the inputs still match. For example, suspending a membership
   should block an old link to that studio and keep links to the member’s other studio working.
3. Read the full report, including `.tenet/issues.txt` if named. Compare “Done when” with the
   contract and request. Reproduce the failure or locate the design breach. A wrong example
   can still point to a broken rule.
4. Ask what could still fail after the obvious fix. Check that case and the one that should
   keep working. For duplication, trace who makes each decision and why the callers must agree.
   Fix related issues together. Check the diff. Run `tenet` once for the batch alongside affected tests.

   For questions, corrections or exceptions, use `tenet reply` instead. It checks edits too.

       tenet reply "1 is needed because earlier messages still load that URL. What would settle 2?"

   Use the displayed issue numbers. Give a fact the checker can verify or name the owner’s decision
   and its limits. The reason goes to every original finding in the issue still open after edits.
   A checker judges each separately. “Narrowed” means only part of the finding remains.
   Follow the updated “Done when” under the same number. Keep the case you already proved.
   An accepted exception lasts only while its conditions hold.

## When to stop

- Finish when the whole change passes and your checks confirm the request and prior behavior.
  If a test still fails, reproduce it on the current files and check the test’s assumptions.
- Keep earlier examples and owner decisions across reports. For a late finding, identify what changed
  or what the earlier review missed. Test the new case alongside the original before undoing a fix.
- If a dispute repeats, explain the exception or ask once for the missing example. Without new
  evidence, leave the issue open. Show the owner what you tried, any conflicting rules and the
  decision you need. Continue independent work.

## Before landing

A reply keeps the last review’s paths and comparison on this branch, including `--all`.
A focused pass leaves issues elsewhere open. Check for uncovered files and follow the repository’s
checks. After committing, compare the summary’s tree ID with the start of `git rev-parse HEAD^{tree}`.
If the ID differs or the review covered only part of the change, run `tenet` on the whole change.
Include the summary and accepted reasons in the pull request, especially any Tenet could not verify.

| Exit | Next step |
| --- | --- |
| 0 | Check the selected paths, comparison and exceptions. Continue the repository's normal checks. |
| 1 | Fix or explain open issues. Resume an interrupted review with the printed command. |
| 2 | No verdict. Resume an interrupted review or address the reported problem, such as a missing key or connection. |

Use `tenet --version` to identify the installation and `tenet serve` to inspect model calls.
For a recurring miss or false alarm, see [write-contracts](../write-contracts/SKILL.md).
