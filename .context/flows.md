---
type: concept
title: Flows
description: What an agent types, what it sees and what it does next.
---

# Flows

## Finish a change

The agent has made an edit. It may be committed or not.

    $ tenet
    3 files changed since main, 5 contracts apply

    ✓ every-file-has-a-home
    ✓ nothing-left-behind
    ✓ no-option-without-a-caller
    ✓ code-reads-as-expected
    ✗ one-way-to-do-each-job

    1  src/mail/send.ts:14  one-way-to-do-each-job
       > for (let attempt = 0; attempt < 3; attempt++) {
       The queue already retries failed jobs three times, so a failing message is now sent up to
       nine times.
       See src/queue/worker.ts:52: if (job.attempts < MOST_ATTEMPTS) await tryAgain(job);
       Done when: send makes one attempt and reports the failure.

    Fix it, or say why it is fine: tenet reply "1 is fine because ..."

    (9 s, $0.01)

    tenet: 4 kept, 1 broken · +18 -2 lines, 0 copied, perplexity 9.1 (usually 8.4) · tree 4be07d1

It fixes the code and runs `tenet` again. The reviewer is asked about finding 1 by number, along with everything else.
Each run says which findings are fixed. When all is well the exit code is 0, and the agent pastes the line that begins with `tenet` into the pull request,
with the accepted reasons that are printed below it.

| Exit code | Meaning | What to do |
| --- | --- | --- |
| 0 | Every contract that governs the change is kept | Land it |
| 1 | Something needs you | Fix it, explain it, or answer the questions |
| 2 | No verdict: the run was cut short, or no contract governs the change | Run it again if it was cut short. Otherwise land it |

## Answer

The agent says everything it has to say at once, in its own words. The same command then reviews the code again.

    $ tenet reply "1 is fine: mail jobs are set to zero retries in src/queue/mail.ts. 2 is fixed. Does 3 mean the old file or the new one?"

    1 (one-way-to-do-each-job) accepted, checked against the code
       ...

    The new one. The old file is not part of this change.

The agent talks to one coordinator, which sorts the reply into reasons and questions. It answers the questions itself. It does not
judge the reasons. Each reason goes to a fresh checker, which reads it beside the finding and either accepts it or quotes the code that
contradicts it. A finding stays open if the reason is false, or does not say why the contract need not hold.

If a reason rests on something outside the repository, such as how a provider behaves or what the owner decided, it is accepted as
"not verified" and counted that way. When the same reason would hold for other code too, Tenet suggests a line for the contract's
Exceptions section, which is where lasting exceptions belong.

## Know the rules before writing

    $ tenet rules src/mail

This prints the contracts that govern a path. It calls no model and returns at once.

## Change a rule

The agent edits the contract like any other file, and the same run uses the new wording. Tenet lists every contract the change adds,
edits or removes, and says when a finding closed because its contract went away. It also reads all the contracts side by side, and
names two that cannot both be kept, or that say the same thing twice.

Contracts are governed by a contract too. `every-contract-can-be-broken` asks that each one holds one rule, that a stranger could say
whether a change keeps it, that its examples show what they claim, and that it covers only the files it needs. A new contract is reviewed
against it like any other change, and `tenet --all .contracts` reviews the ones that are already there.

## Learn from a problem that got through

Someone finds a bug that Tenet should have stopped. The agent looks for the change that brought it in, and writes the rule that would have
stopped it. Then it tries the rule on that change:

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

It reads three things from this: whether the examples are clear, whether the rule catches the problem and nothing else already does, and
what the rule says about changes that nobody complained about. If something is off, it changes the words and runs the same command again,
which asks only about the new words. It stops when the problem is found three times of three and every other finding is one it would act on.
The result goes into the pull request with the contract.

The same command helps with a contract that is wrong too often. Once it is edited, Tenet compares the new words with the old ones.

The [write-contracts skill](../skills/write-contracts/SKILL.md) teaches these steps, and says when a linter, a test or no rule at all is the
better answer. Exit code 0 means that everything was measured, whatever came out, and 2 that something was not.

## Work without a model key

Tenet writes its questions to one file and prints one sentence to give to a fresh subagent, which writes its answers beside it. Then the
agent runs the same command again. These findings have not been checked, so they are marked "unconfirmed". A reply has to begin
with the number of a finding, and the subagent judges the reason. `tenet eval` always needs a key.

## Improve what is already there

`tenet --all src/mail` reviews the code as it stands. For a bigger change of shape, the
[reshape skill](../skills/reshape/SKILL.md) asks three designers who cannot see each other's work, picks one, and writes
the target down as a contract. Later changes can then only move toward it.

## Start in a new repository

`tenet init` writes six starting contracts into `.contracts/`. The first has a short table for the agent to fill in: each
module and its job. The last is about contracts themselves. They are a start, and an owner who wants something else should delete them.
