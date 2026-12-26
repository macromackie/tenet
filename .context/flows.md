---
type: concept
title: Flows
description: What an agent types, what it sees and what it does next.
---

# Flows

Set `OPENROUTER_API_KEY` to your OpenRouter API key and make sure you can reach
OpenRouter. This applies to every command, including `rules`, `init`, `serve`, `eval`
and `reply`. Only `tenet --help` and `tenet --version` are exempt.

## Finish a change

1. Run `tenet rules src/mail` to read the contracts for the files you plan to change.
   Check [which behavior the owner wants reviewed](#change-a-rule).
2. Fix known mistakes first. Run `tenet` on the whole change from the merge base,
   including uncommitted work. Run remaining checks alongside it if they leave the
   reviewed files unchanged. Before reading the verdict, check the request and a
   nearby working case at the public entry point. Reuse passing results when the inputs still match.
3. Read the whole report. If Tenet names `.tenet/issues.txt`, open it. Compare
   “Done when” with the request. Reproduce each claimed failure or locate
   the breach of a written rule. Keep the examples, results and owner decisions for
   the next report.
4. Ask what could still fail after the obvious fix. Trace each route, including
   the next call after a failure. Fix related problems together. Check the diff.
   Run `tenet` once for the batch alongside affected tests. To ask a question,
   correct a claim or explain an exception, use `tenet reply` instead. It checks edits too.
5. Check the scope, uncovered files and accepted reasons. Verify the request,
   prior behavior and the repository's required checks. After committing, compare
   the summary's tree ID with the start of `git rev-parse HEAD^{tree}`. If they
   differ or the review covered only part of the change, run `tenet` on the
   whole change. Include the tree ID and accepted reasons in the pull request,
   especially those the checker could not verify.

**When the whole diff passes and your checks agree, finish.** Repeating the
same review can reuse the same answers. If your check fails after a pass,
reproduce it on the reviewed files. Check the test's assumptions before
changing working code. A real failure still needs a fix and another review.

In the [recorded example](../workspaces/web/site/index.html), a sender retries mail that the queue
already retries. Several findings need one edit, so the author gets one issue number. Removing the
loop is only part of the fix. If the sender swallows the failure, the queue cannot retry. Test a
failed send as well as a successful one.

    tenet reply "Where do failed jobs retry now?"

## Reply and recheck

A reply takes a new snapshot using the last review's paths and comparison on this branch.
After `tenet src/mail`, a reply reviews changes in that folder. After `tenet --all src/mail`,
it reviews the whole folder. `--all` has its own history. Return to `tenet` to review
the branch diff. Issues outside the selected paths stay open for a later review.
If a contract's patterns stop covering an unresolved issue on a selected file, restore coverage
to check it. Tenet keeps that issue open and withholds a passing result.

Use the issue numbers you saw. You can address several in one reply. Name the
fact or owner decision behind each correction or exception and where it applies.
Your reason goes to every original finding in that issue still open after
edits. A checker judges each finding separately, even when several share
a contract. Say which claim you dispute and which still needs a fix.

If you disprove part of a finding, look for “Narrowed” under the same number.
Earlier replies explain how the decision changed. Follow the updated “Done when”.
For example, if only HTTP errors trigger extra attempts, fix those retries and
keep the test showing connection failures already reach the queue.

| Exit code | What to do |
| --- | --- |
| 0 | Check which paths and comparison you reviewed and which files had no matching contract. |
| 1 | Fix or explain open issues. If the report says “Not finished”, use the printed command to resume that work. |
| 2 | No verdict. Restore OpenRouter access if needed. Resume with the printed command or use `tenet rules <path>` to check coverage. |

## When to pause

For a late objection, check the current callers and rule. Did the repair break
something? Did an assumption change? Did the earlier review miss a failure or
an explicit design rule? If the issue is real, test the new case alongside the
one the last repair protected. An interrupted review leaves a question unanswered.
Resume it with the printed command before concluding that a fixed problem has returned.

If the same dispute repeats, explain the exception or ask once for the missing example.
If the answer adds no fact that changes the fix, **pause edits on that issue and leave it
open**. A new number or wording alone changes nothing. Show the owner the evidence,
what you tried and the decision you need. Continue independent work.

## Change a rule

If the owner wants Tenet to check behavior, state the rule in an ordinary contract.
You can link to the specification or public tests the owner chose. For example,
a rule in `.contracts/` could say that downloads through existing links must
follow the current `[membership policy](../docs/access.md)`. If a review
keeps raising cases the service excludes, link the part of the policy
that [defines the supported inputs](research/interruptions.md#which-inputs-count).

Tenet can show the reviewer and checker short excerpts from those files in the
frozen tree. It never fetches remote links. The contract says what the owner
requires. A filename like `REQUEST.md` gives a document no special authority.
For a one-off request, capture the example in a test. If the owner adopted only
design rules, a pass covers only those rules.

Edit the contract like any other file. Tenet uses the new wording, lists contract
changes and explains when a finding closes because its contract went away.
When adding or editing a contract, check the report for conflicting or duplicate rules.

`every-contract-can-be-broken` asks whether each contract gives a stranger one rule
they can check, accurate examples and the right scope. Run `tenet --all .contracts`
to review existing contracts too.

## Learn from a problem that got through

Find the change that introduced the problem. Could a type, test or linter catch it reliably?
Use that check if it can. Otherwise look for an existing contract that covers the decision.
Improve its wording or examples if needed. Add a rule only when the owner wants the same
judgment applied elsewhere. A one-off mistake may need only a fix.

Try the rule on the original change. For example, closing a branch should end the staff access
that depended on it.

    $ tenet eval a-grant-ends-with-its-subject --on a73db06
    Its examples show what they are meant to show.

    a73db06, read 3 times: 1 finding.

    src/branches.ts:36
       > await tx.query("update branches set closed_on = $2 where id = $1", [branchId, today()]);
       ...
       Found 3 times of 3. Without this contract: 0 of 3.

    ...

    The last 4 other changes to files it governs, read once each: 0 findings.

    If you would not act on one of these findings, or one is missing, edit the contract and run this again. Only its new
    words are asked about.

    (11 s, $0.02)

Check the examples, what the other contracts already found and what the new rule says about
nearby changes. Aim for three catches in three readings of the original incident. Inspect each
other finding. Would the owner act on it? If the rule only works on this exact example, try a
different incident before broadening it. Include the result with the contract in the pull request.

For an edited contract, the same command compares the new wording with the old.
Exit code 0 means the measurement finished, whatever the findings. On exit 2,
read the message. Resume an interrupted run with the printed command. If no file in
the named commit is governed, check `applies` and widen it only if the rule belongs there. See the [write-contracts skill](../skills/write-contracts/SKILL.md).

## Improve what is already there

Use `tenet --all src/mail` to review the code as it stands. The [reshape skill](../skills/reshape/SKILL.md)
compares designs before planning a migration.

## Start in a new repository

`tenet init` adds six starter contracts without replacing existing files. Keep the rules that fit.
Optionally add a table of real modules and their jobs to `every-file-has-a-home.md`.
