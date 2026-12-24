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
| Did the advice help? | Give two authors the [same repair](research/repair.md). Show only one Tenet's review. Test both results independently. |
| Did the design get easier to change? | Give a fresh author the next ordinary task on each resulting version. Check what still works and where the policy had to change. |

The [workflow comparison](../workspaces/evals/README.md#workflows) starts with a draft
that passes its public examples. Give both authors the same chance to investigate and
repair it. Only one sees Tenet's review. Then give a fresh author each result and the
same new request. Neither follow-up gets a review.

Count a complete success only when both changes pass. To study the cost of the next
change, also compare the pairs where both first authors succeeded. A follow-up that
rescues an earlier failure is useful evidence, but the first author still missed it.

## Make the hard cases fair

**Keep routine cases.** A new contract should catch the incident that motivated it in
three fresh readings out of three. Check that it leaves a correct change alone. This is
a useful test of the wording. It says little about a different incident.

**Make difficult cases look like real work.** Give the author the request a maintainer would
receive. Leave the relevant evidence in the repository, where a real author could find it.
Include mistakes that pass existing tests, sensible exceptions and changes where the best
response is to leave working code alone. A difficult set should expose misses. Perfect recall
is a poor goal if it rewards speculative findings or unnecessary edits.

**Keep a separate holdout.** Difficulty and novelty are different. Reserve unseen routine
and difficult tasks. Keep all variants of one incident together. Once a result guides a change
to Tenet, use fresh incidents to decide whether the improvement generalizes.

## Check the whole design

For a [retry migration](goals.md#choose-the-design-you-want-to-keep), try changing the retry
limit after the first edit. Count actual sends during an outage.
Check that jobs still retry, success stops the retries and unrelated senders retain their promises.
Accept a complete migration or a safe step that meets the task.

Pair this with a case where a receipt can wait and a password reset must fail immediately.
Forcing both through the same retry policy would break the second case. State the required
behavior before seeing the patches and accept every design that meets it. Diff size and
helper counts alone tell us little.

## Decide what to keep

- **Count wins and losses separately.** Group results by whether the first author saw Tenet’s
  review. Count wins unique to each group and ties. Break results down by task and repository.
  Repeating one task measures variation on that task.
- **Count the harm.** Check lost behavior, missed serious problems, false alarms, unnecessary
  edits and rejected valid exceptions. Inspect the cases behind each count. An edit to a clean
  change deserves a look before calling it harmful.
- **Count the full cost.** Measure elapsed time through a verified result, including reviews,
  edits, disputes, retries and tests. Charge both sides for failed attempts. Report completion
  rates beside typical and slow times. Report total spend per verified completion. Count
  overlapping work once in elapsed time.
- **Choose the simpler design when results are close.** A change that saves time by skipping a
  required check fails the [principles](principles.md). A slower review can earn its cost by
  preventing serious mistakes. Name the tradeoff and the tasks that justify it.

Working targets for ordinary reviews are about ten seconds for a small change and twenty for
a hundred files. Aim for at least nine real findings in ten. Have someone independently
check each finding, including problems the expected answers missed. See the [measurements](evidence.md) for actual results.
