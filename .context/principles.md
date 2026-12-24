---
type: strategy
title: Principles
description: How to decide what belongs in Tenet and what to do when good aims compete.
---

# Principles

## What deserves a finding?

**Name the rule and the cause.** Code can point to a copy or count lines. The reviewer
must show how the selected change breaks a rule the owner chose. Follow each operation
from caller to result, even through unchanged files outside the selected paths.
Use `tenet --all` to judge existing code in its own right.

**Show the consequence.** Try the same input on paths that should agree. Check whether
the rule actually requires agreement. Any of these can establish a breach.

| Evidence | What to show |
| --- | --- |
| Working behavior breaks | The active loan list used to return all rows. A new default limit hides loan 201. |
| The change breaks an explicit design rule | The contract assigns fee policy to loans. The change moves the calculation into the queue and leaves only a forwarding function in loans. |
| One policy now needs two edits | The booking email formats pickup and return dates separately. Change the existing date format in one place and the email shows two styles. |

A rule against unused options needs evidence about today's callers. Inventing a future
caller adds nothing. Similar code can serve different jobs. Allow a migration that moves
real work toward a clear destination, protects callers and says when the old path can go.

## What does the author need?

**Give the author one batch.** Combine findings one edit can settle. Keep independent
defects separate even on the same line. If the rules conflict, name the decision the
owner must make. Show complete diagnoses in order. On a long report, index the remaining issues and tell the author where to read them.

**Test the advice.** Have an independent checker look for the strongest evidence against
the finding. Would the proposed fix solve the failure and preserve nearby behavior?
Show the relevant line, the consequence and [an example the author can try](research/repair.md#compare-the-advice).
State the required outcome under “Done when”. Leave the implementation open unless the rule specifies it.

For the [loan lists](../workspaces/evals/cases/loans-that-have-ended.yaml), hard-coding
200 removes the unused option but still hides loan 201. Give the author a way to check both lists.

> **Done when** the unused limit option is gone, all active loans appear in due date
> order even with 201 loans, and all ended loans appear latest first.

## What changes after an edit?

**Check the repair against the current code.** Use the latest edits to guide a fresh
look at the full selected diff. Try the original trigger and check for new failures.
If the same obligation remains unmet for that operation, keep the issue number and
refresh the title, evidence, consequence and outcome together. A moved line proves
little. For a late finding on earlier edits, explain what the first review missed.

**Check that earlier decisions still apply.** An exception for a sender used only
by an interactive command can survive a comment edit. A new queued caller or a stricter
rule can invalidate it. Give a fresh checker any new or revised claim. Before reversing
advice, explain which premise failed or what stronger evidence came to light.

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
