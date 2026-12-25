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

1. Run `tenet` before committing. Allow two minutes. It reviews the whole diff from the merge base with
   the main branch, including uncommitted work. Check the comparison, paths and any uncovered files.
2. Read the whole report before editing. If Tenet names `.tenet/issues.txt`, read it first.
   Several findings can share one issue number. Follow each from caller to result. Reproduce the
   failure or pinpoint the rule the change breaks. Check “Done when” against the request.
3. Find every path that makes the same decision. Fix related issues together. Test each failure
   and a nearby case that should still work. After removing retries from a sender, check that both
   a 503 response and a failed connection reach the queue as failures. A success should end the job.
4. Run `tenet` again **or** use `tenet reply` to check the edits and explain exceptions.
   You can include several issue numbers and questions in one reply.

       tenet reply "1 is needed because earlier messages still load that URL. What would settle 2?"

   Use the numbers you saw. Give a fact the checker can verify or name the owner decision and its limits.
   A checker considers the reason separately under each contract for findings still open after the edits.
   A fix removes the problem. An accepted exception depends on its stated conditions. Check whether
   a new caller or a change to a rule invalidates them.

## When to keep editing

- After edits, Tenet checks the repair and the full selected diff. For a late finding, identify
  what changed or what the earlier review missed. Fix any remaining failure or rule violation.
  Before undoing a working fix, test the original case and the new one together.
- If the same dispute repeats, explain the exception or ask once for the missing example. If the answer
  adds no evidence that changes the fix, pause edits on that issue and leave it open. A new number or
  wording alone changes nothing. Tell the owner what you tried, what the evidence shows and which decision
  remains. Continue independent work.
- If two rules genuinely conflict, name the choice for the owner. Keep both requirements visible.

## Before landing

A reply uses the last review’s paths and comparison on this branch. After `tenet src/mail` it reviews only
changes there. After `tenet --all src/mail` it reviews all existing code there. A focused pass leaves issues
elsewhere open. After committing, compare the tree ID in the summary with the start of
`git rev-parse HEAD^{tree}`. If the ID differs or the scope omitted part of the change, run
`tenet` on the whole change. Include the summary and accepted reasons in the pull request, especially any
Tenet could not verify. Follow the repository's checks.

| Exit | Next step |
| --- | --- |
| 0 | Check the selected paths, comparison and exceptions. Continue the repository's normal checks. |
| 1 | Fix or explain open issues. Resume an interrupted review with the printed command. |
| 2 | No verdict. Resume an interrupted review or address the reported problem, such as a missing key or connection. |

Use `tenet --version` to identify the installation and `tenet serve` to inspect model calls.
For a recurring miss or false alarm, see [write-contracts](../write-contracts/SKILL.md).
