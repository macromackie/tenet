---
type: strategy
title: Evaluation
description: How to tell whether Tenet helps an agent finish better work in less time.
---

# Evaluation

**Does the same agent finish better work sooner with Tenet?** Count a verified completion
only when the author submits the change and independent checks pass for both the request
and existing behavior. An assisted author also needs a complete Tenet pass on that exact
change. Report correct but unsubmitted work, wrong passes, owner decisions and timeouts
separately.

Repository tests can check how Tenet handles scripted answers. Use live reviews to
measure what authors actually see, how long they wait and what the review costs.

## Match the test to the question

| Question | How to answer it |
| --- | --- |
| Does this contract express the owner's intent? | Use [`tenet eval`](flows.md#learn-from-a-problem-that-got-through) to check the examples, catch the original problem and leave nearby correct changes alone. |
| Did the author get useful advice? | Grade the visible cause, consequence and proposed outcome separately. Trace a miss back through grouping, checking and review. |
| Is the review consistent? | [Repeat the same review](research/evidence.md#repeat-the-review) with fresh history. Separately track the issue as the author edits. |
| Did the advice help? | Compare [the author's actual edits](research/repair.md) with what the advice asked for. Check the grader against valid alternatives. |
| Did the design get easier to change? | Give a fresh author the next ordinary task on each resulting version. Check what still works and where the policy had to change. |

## Test the whole review

**First report.** From one working parent, try a serious fault alone, an easier independent
fault alone, both together and neither. Does the serious fault still reach the author beside
the easier one? Count each correct diagnosis once in the first report. Read
`.tenet/issues.txt` when the terminal points to it. Exclude later reports. Check that
the fixes work together. Audit unexpected findings too.

**After edits.** Review the same edit twice. Keep the branch’s earlier reviews, issue numbers
and cached answers for one run. Start the other with empty storage. This measures the
combined effect of history on that edit. Try a partial repair,
a different valid solution, a move and a reply alongside edits. For each exception, pair a
harmless edit with one that breaks its premise. Distinguish restoring the exact faulty tree
from a recurrence through another caller. Test the new caller with fresh history too.

**Author decisions.** A scripted fix tests whether the review can recognize a repair.
Run [repair sessions](../workspaces/evals/src/workflows/sessions.ts) with the compiled
CLI, `OPENROUTER_API_KEY` and access to OpenRouter. Let the author see each real answer
before choosing to edit, test, reply, submit or ask the owner.
In the pilot, allow two repair batches after the initial review. One response
with applied edits, a reply or both counts as one batch, however many files
it changes. A test alone, a rejected patch or a submission consumes a turn
without starting another review. Reserve a turn for submission. Changing an
issue number cannot renew that allowance. If another batch is needed, record the open work
and count the attempt as unfinished. Check how often this stops wasted edits and how often
it cuts off useful recovery. The CLI has no such limit.

## Compare the same draft

Give fresh authors copies of the same draft. Compare the candidate, Tenet 2.4.0 and
an unaided author. Match model, tools, tests, time and spending limits. Charge review
to the assisted author. Alternate the order. Keep ordinary drafts, including correct
ones, separate from [deliberately faulty drafts](research/repair.md#choose-the-starting-point).

Use the [16 workflows](../workspaces/evals/README.md#workflows) and
[12 partial fixes](../workspaces/evals/README.md#incidents) for development.
Vary evidence, the briefing on earlier decisions and scheduling separately.
Replay the [same sequence of edits](../workspaces/evals/README.md#stability) with
fresh reviewer answers in both runs. To isolate the briefing, keep the same branch state
and numbering rules. Show earlier decisions in only one run. Check for
contradictory advice and mistakes that persist after the evidence changes.
Test resumption separately. Interrupt a question and rerun it on identical inputs.
A reviewer must read a changed assignment afresh.
Use full reviews as the reference for any experiment that reuses earlier passes after
edits. A new caller can break an assumption even when the assigned files are unchanged.

## Make the hard cases fair

**Keep routine cases.** A new contract should catch the incident that motivated it in
three fresh readings out of three. Check that it leaves a correct change alone. This is
a useful test of the wording. It says little about a different incident.

**Start from the symptom.** Give the author the request a maintainer received and
the files they could read at that point. Keep later commits, reference fixes, hidden
checks and the next request out of sight. If a rule was written after seeing the
failure, report it as an experiment in [contract wording](research/evidence.md#check-the-rule-first).

**Reserve unseen tasks for the final comparison.** Freeze the protocol, then test at
least 30 unseen incidents across several repositories. Include clean changes, difficult
failures, valid exceptions and migrations. Keep all variants of one incident together.
Once an incident guides a change to Tenet, use a fresh one to see if the change helps elsewhere.

## Check the whole design

Run the next task on each resulting version with a fresh author who cannot see
the earlier review. Test the new request and rerun all earlier checks. Count a complete
success only if both changes passed when submitted.

To compare design, start with pairs where both first changes worked and the next
request still needs work on each. Report already solved tasks and recovery from
earlier failures separately. Where possible, try the same requests on the maintainer's
accepted version as [a point of comparison](research/repair.md#compare-the-next-change).

For a [retry migration](goals.md#choose-the-design-you-want-to-keep), try two requests.
Give each author a fresh copy of the same starting version.

- Change the retry limit. Count actual sends during an outage. Check that success stops retries.
- Make password resets fail immediately. Check that queued receipts still retry.

Accept any implementation that meets those needs. File and helper counts alone
tell us little about the work it took.

## Decide what to keep

**Stop and investigate** if an open issue silently disappears, an incomplete review
passes or a serious regression gets through that the previous version caught.

These are targets for comparison with 2.4.0. See [evidence](evidence.md) for measured results.

| Measure | Target |
| --- | --- |
| Useful advice | At least 9 in 10 visible findings withstand independent review. |
| Convergence | At least 90% of independently verified complete fixes clear on the next review. Cut wasted rounds per session by at least 25%. |
| Finished work | At least as many verified submissions and follow-ups that preserve earlier behavior. |
| Speed and cost | Cut 90th percentile time to verified completion by 20% without increasing spend per success. |

Count a round as wasted only if a false, stale, contradictory or already settled demand
was the sole reason for another edit or dispute. Separate real problems discovered late
from new defects introduced by the repair.

Count every attempt. Charge each side for the draft once. Count overlapping work once
in elapsed time. Include reviews, edits, replies, retries and tests. For time comparisons
charge unsuccessful attempts the full window. Show first review time, wait after edits,
total time, median and 90th percentile.

Report paired wins, losses and ties by incident and repository, with uncertainty across
incidents. Five wins on one incident still tell us about one incident. If the result
depends on a few slow calls or one task, gather more evidence. When results are close,
prefer the [simpler design](principles.md#what-belongs-in-tenet).
