---
type: concept
title: Flows
description: What an agent types, what it sees and what it does next.
---

# Flows

## Finish a change

1. Run `tenet rules src/mail` to read the contracts for the files you plan to change. This uses no model.
2. Edit the code and run `tenet`. Independent tests can run alongside the review if they leave the
   reviewed files alone. Check the paths and comparison Tenet used. The tree ID identifies the snapshot
   it saw. If any of these differ from what you intend to land, rerun `tenet` on that change.
3. Check the result against the original request, even after a pass. For each issue, try the
   action that triggers the problem. What should happen? What must still work after the fix?
4. Fix the cause, test the behavior and run the printed command. If the rule does not apply here,
   explain why. A question and a reason can go in one reply.

In the [recorded example](../workspaces/web/site/index.html), a sender retries mail that the queue
already retries. Several findings need one edit, so the author gets one issue number. Removing the
loop is only part of the fix. If the sender swallows the failure, the queue cannot retry. Test a
failed send as well as a successful one.

    tenet reply "I removed the loop. Where do failed jobs retry now?"

## Reply and recheck

A reply takes a new snapshot using the last review's paths and comparison on this branch. After
`tenet --all src/mail`, a reply still reviews the whole mail folder. Run `tenet` to start a review of the whole
change. Issues outside a narrower review stay in history and cannot fail it. If a contract changes its patterns and
stops covering an unresolved issue on a selected file, restore coverage to check it. Tenet keeps that issue
open and withholds a passing result.

A reason for one issue goes to each contract involved. Some can accept it while others still need a fix.
The summary lists accepted reasons and marks any the checker could not verify. Include them with the tree ID
in the pull request. Follow the repository's own checks before merging.

| Exit code | What to do |
| --- | --- |
| 0 | Check which paths and comparison you reviewed and which files had no matching contract |
| 1 | Fix the issue, explain the exception or have a fresh agent answer the questions |
| 2 | No verdict. Run the printed command to resume or use `tenet rules <path>` to check coverage |

## Change a rule

The agent edits the contract like any other file, and the same run uses the new wording. Tenet lists every contract the change adds,
edits or removes, and says when a finding closed because its contract went away. It also reads all the contracts side by side, and
names two that cannot both be kept, or that say the same thing twice.

Contracts are governed by a contract too. `every-contract-can-be-broken` asks that each one holds one rule, that a stranger could say
whether a change keeps it, that its examples show what they claim, and that it covers only the files it needs. A new contract is reviewed
against it like any other change, and `tenet --all .contracts` reviews the ones that are already there.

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

The same command helps with a contract that is wrong too often. Once it is edited, Tenet compares the new words with the old ones.

The [write-contracts skill](../skills/write-contracts/SKILL.md) teaches these steps, and says when a linter, a test or no rule at all is the
better answer. Exit code 0 means that everything was measured, whatever came out, and 2 that something was not.

## Work without a model key

Tenet writes its questions to one file and prints one sentence to give to a fresh subagent, which writes its answers beside it. Then the
agent runs the same command again. These findings have not been checked, so they are marked "unconfirmed". A reply has to begin
with the displayed issue number. The subagent judges the reason for every finding in that issue. `tenet eval` always needs a key.

## Improve what is already there

Use `tenet --all src/mail` to review the code as it stands. The [reshape skill](../skills/reshape/SKILL.md)
compares designs before planning a migration.

## Start in a new repository

`tenet init` adds six starter contracts without replacing existing files. Keep the rules that fit.
Optionally add a table of real modules and their jobs to `every-file-has-a-home.md`.
