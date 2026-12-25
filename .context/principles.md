---
type: strategy
title: Principles
description: How to decide what belongs in Tenet and what to do when good aims compete.
---

# Principles

## What deserves a finding?

**Name the rule and the cause.** Show how the selected change breaks a contract
the owner chose. A change can promise a new result and deliver it to only some
callers. Point to the edit that creates that obligation and the route that escapes
it, even if that route lies outside the selected files. Leave unrelated old defects
out of a diff review. Use `tenet --all` to judge existing code in its own right.

**Show the consequence.** Trace an input the caller can actually supply. Check the
guards that might prevent the failure. Compare the result before and after the change.
Any of these can establish a breach.

| Evidence | What to show |
| --- | --- |
| A new promise is only partly kept | The contract requires suspension to block member access. The new guard closes the timeline but an existing link still opens the file. |
| Working behavior breaks | The active loan list used to return all rows. A new default limit hides loan 201. |
| The change breaks an explicit design rule | The contract assigns fee policy to loans. The change moves the calculation into the queue and leaves only a forwarding function in loans. |
| One policy now needs two edits | The booking email formats pickup and return dates separately. Change the existing date format in one place and the email shows two styles. |

A rule against unused options needs evidence about today's callers. Inventing a future
caller adds nothing. Similar code can serve different jobs. Allow a migration that moves
real work toward a clear destination, protects callers and says when the old path can go.

## What does the author need?

**Check each route.** Trace the same case through every path to a required
result, even if the first one works. Include routes that bypass the edited code.
Follow the next call with earlier state still in place. Compare the nearest
case the rule allows to differ.

Suppose a guest may see only events since joining. An editor downloads the full
history, then becomes a guest. With the same account and events, a fresh export
may respect the cutoff while a cached download still returns everything. Check
both routes again when the editor role returns.

**Give the author one batch.** Combine findings one edit can settle. Keep independent
defects separate even on the same line. If the rules conflict, name the decision the
owner must make. Show complete diagnoses in order. On a long report, index the remaining
issues and tell the author where to read them.

**Test the advice.** Have an independent checker look for the strongest evidence against
the finding. Would the proposed fix solve the failure and preserve nearby behavior?
Show the relevant line, the consequence and [an example the author can try](research/repair.md#compare-the-advice).
Distinguish tracing the code from running a test.
State the required outcome under “Done when”. Leave the implementation open unless the rule specifies it.

For the [loan lists](../workspaces/evals/cases/loans-that-have-ended.yaml), hard-coding
200 removes the unused option but still hides loan 201. Give the author a way to check both lists.

> **Done when** the unused limit option is gone, all active loans appear in due date
> order even with 201 loans, and all ended loans appear latest first.

## What changes after an edit?

**Start with the repair.** Try the original trigger and the closest case that should
still work. Follow the edits through callers, including unchanged ones. Check the
whole selected diff for other failures too. For a continuing breach, link the earlier
finding and refresh the title, evidence, consequence and outcome together.

**Explain a late finding.** Compare the repair with the last complete review.
Which failure did the edit introduce? Which premise changed? Which failure or
explicit design rule did the earlier review miss? A list of edited files alone
cannot establish when a line changed. If the comparison is unavailable, check
the full assignment and say what the current code proves.

Have a fresh checker verify the claim and supply any missing proof it can establish.
A real breach still matters when the reviewer left out the explanation. A change
of preference alone cannot justify another edit.

**Keep exceptions within their scope.** A comment edit leaves an exception for an
interactive sender intact. If a new queued caller uses that sender, check the queued
path against the rule. An exception for the interactive command can still be valid.
If the owner allowed it only while that command was the sole caller, the exception
expires. Reopen the original operation under its number and report any separate
failure in the new caller as its own finding.

**Keep the limits visible.** A reviewer can confirm a fix. A checker can accept a reason
for an exception. State its scope and flag facts the checker could not verify. Explain
closures when a file leaves the change or a contract disappears. Repeating or narrowing
the review cannot settle a finding. A pass requires at least one contract and no open
issues or unanswered questions in scope. Name uncovered files. If a checker cannot
finish, report the incomplete review.

## What belongs in Tenet?

**Keep the smallest system that does the job.** Git owns snapshots and searches.
[Pi](https://github.com/earendil-works/pi) runs the agents. Types, tests and linters handle
what they can decide reliably. Keep experiments in the [evaluation suite](../workspaces/evals/README.md).
A new option, agent or abstraction needs a real job that the simpler design cannot do.

**Fix the source of the mistake.** Reproduce the failure. Use the code and the owner's rule
to decide what the reviewer should have concluded. Then examine the contract, the
evidence the reviewer saw, the question and the model. Fix the part that failed.
Add code only when simpler remedies fall short. Try the fix on a different incident
and on a change that should pass.
