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

1. Pick a case from the request that could expose a mistake and a nearby case that must still work.
   For a membership suspension, try a link issued before suspension. Check that it stops working
   during suspension and works again after restoration. Try the same person’s other studio too.
2. Run `tenet` before committing. Allow two minutes. It reviews the whole diff from the merge base with
   the main branch, including uncommitted work. Run your checks before reading the verdict. They can
   run alongside Tenet if they leave the reviewed files unchanged.
3. Check the comparison, paths and any uncovered files. Read the whole report before editing.
   If Tenet names `.tenet/issues.txt`, open it for the full list.
   Several findings can share one issue number. Follow each from caller to result. Reproduce the
   failure or pinpoint the rule the change breaks. Check “Done when” against the request.
4. Combine your results with the report. Trace the same case through other routes even if the first
   works. An old link might bypass the check on the timeline. Fix related problems together and
   test each failure and the cases you need to preserve.
5. Run `tenet` again **or** use `tenet reply` to check the edits and explain exceptions.
   You can include several issue numbers and questions in one reply.

       tenet reply "1 is needed because earlier messages still load that URL. What would settle 2?"

   Use the numbers you saw. Give a fact the checker can verify or name the owner decision and its limits.
   A checker considers the reason separately under each contract for findings still open after the edits.
   A fix removes the problem. An accepted exception depends on its stated conditions. Check whether
   a new caller or a change to a rule invalidates them.

## When to keep editing

- Finish when the whole change has passed and your own checks cover the request and prior behavior.
  If nothing changed, Tenet can reuse its answers. If a check exposes a specific failure,
  fix it, rerun that check and review the edited files.
- If a review was interrupted, resume with the printed command. An unanswered question alone
  does not mean a fixed problem has returned.
- After edits, Tenet checks the repair and the full selected diff. For a late finding, identify
  what the repair broke, which assumption changed or what the earlier review missed. A real
  violation still needs a fix or an explanation, even if the line has stayed the same.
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
