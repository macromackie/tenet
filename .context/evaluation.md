---
type: strategy
title: Evaluation
description: How to tell whether Tenet helps an agent finish better work in less time.
---

# Evaluation

**Does the same agent finish better work with Tenet?** Compare what the author actually
lands, how long it takes and what the next person has to do. Use the findings to explain
the difference.

## Match the test to the question

| Question | How to answer it |
| --- | --- |
| Does this contract express the owner's intent? | Use [`tenet eval`](flows.md#learn-from-a-problem-that-got-through) to check the examples, catch the original problem and leave nearby correct changes alone. |
| Did the author get useful advice? | Grade the visible issue for cause, consequence and a workable fix. Trace a miss back through grouping, checking and review. |
| Is the review consistent? | [Repeat the same review](research/evidence.md#repeat-the-review) with fresh history. Separately track the issue as the author edits. |
| Did the advice help? | Give two authors the [same repair](research/repair.md). Show Tenet's review to one author. Test both results independently. |
| Did the design get easier to change? | Give a fresh author the next ordinary task on each resulting version. Check what still works and where the policy had to change. |

## Compare the same draft

The [workflow comparison](../workspaces/evals/README.md#workflows) uses drafts that
pass public examples. The [public package incidents](../workspaces/evals/README.md#incidents)
start with a request and a pinned snapshot. Save the author's first submission and
distinguish a time or turn limit from a claim that the work is done. Include correct drafts. Report results on [known failures](research/repair.md#choose-the-starting-point)
separately. They tell us what Tenet can repair when there is a mistake to find.

Give two fresh authors copies of the same draft. Let one check it unaided and the
other use Tenet. Match the model, tools, tests, time and spending limits. Include
Tenet's review in its author's budget. Alternate which side goes first. To compare
two versions of Tenet, try each on that same draft under the same limits.

## Make the hard cases fair

**Keep routine cases.** A new contract should catch the incident that motivated it in
three fresh readings out of three. Check that it leaves a correct change alone. This is
a useful test of the wording. It says little about a different incident.

**Start from the symptom.** Give the author the request a maintainer received and
the files they could read at that point. Keep later commits, reference fixes, hidden
checks and the next request out of sight. If a rule was written after seeing the
failure, report it as an experiment in [contract wording](research/evidence.md#check-the-rule-first).

**Reserve unseen tasks for the final comparison.** Include routine changes, difficult
failures and valid exceptions. Keep all variants of one incident together. Once an
incident guides a change to Tenet, use a fresh one to see if the change helps elsewhere.
Perfect recall would be a poor trade for speculative findings on correct changes.

## Check the whole design

Run the next task on each resulting version with a fresh author. Neither author sees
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

- **Count wins and losses separately.** Group results by whether the first author saw Tenet’s
  review. Count wins unique to each group and ties. Break results down by task and repository.
  Show how many distinct incidents changed outcome. A single win repeated five times
  still tells us about one incident.
- **Count the harm.** Check lost behavior, missed serious problems, false alarms, unnecessary
  edits and rejected valid exceptions. Inspect the cases behind each count. An edit to a clean
  change deserves a look before calling it harmful.
- **Count the full cost.** Measure elapsed time through a verified result, including reviews,
  edits, disputes, retries and tests. Charge each side for the common draft once and
  include failed attempts. Count overlapping work once in elapsed time. Show completion
  rates, median and 90th percentile times, and total spend per verified completion.
- **Choose the simpler design when results are close.** A change that saves time by skipping a
  required check fails the [principles](principles.md). A slower review can earn its cost by
  preventing serious mistakes. Name the tradeoff and the tasks that justify it.

Working targets for ordinary reviews are about ten seconds for a small change and twenty for
a hundred files. Aim for at least nine real findings in ten. Have someone independently
check each finding, including problems the expected answers missed. See the [measurements](evidence.md) for actual results.
