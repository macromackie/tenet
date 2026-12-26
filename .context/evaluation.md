---
type: strategy
title: Evaluation
description: How to tell whether Tenet helps an agent finish better work in less time.
---

# Evaluation

**Does the same agent finish better work sooner with Tenet?** Count a verified submission
only when the author submits the change and independent checks pass for both the request
and existing behavior. An assisted author also needs a complete live Tenet pass on that
exact tree. A better diagnosis can still lead to a tie if both authors fix the bug.

See [evidence](evidence.md) for measured results. Keep earlier
scores when adding a check. Label any replay of saved edits with the new check separately.

## How to iterate

1. **Find the first expensive decision.** Read the author's actual report
   and last test result. Did the author already know the problem? Could
   they check it without reconstructing the review? Count any edits,
   lookups and rejected turns it prompted.
2. **Change one thing on known cases.** Pair a failure with a valid
   alternative. Hold the editor fixed to compare advice. Hold the advice
   fixed to compare editors. For a speed change, keep coverage fixed.
   A cheaper model request only helps if the author finishes sooner.
3. **Try to break the proposed fix.** Change the next caller, the order
   of two actions or [one intervening event](research/next-case.md).
   Check what the caller receives at each step. Keep private checks out of
   the review. Record the cases tried and the remaining uncertainty.
4. **Decide whether to go further.** Keep a smaller change that resolves
   a demonstrated failure. Drop an experiment that only adds work.
   Use fresh batches to judge the combined workflow. If repeated trials
   stall for the same reason, revisit when and how the author asks for
   review before writing a longer prompt.

## Measure convergence

Start at the author's first diff. Count every invocation, including replies,
interruptions and retries. Track two distinct events.

1. **First working repair.** Start with a faulty draft. Find the first reviewed
   repair that passes independent checks for the request and prior behavior.
   Did Tenet clear that very tree? Count drafts that never reached a working
   repair separately.
2. **Verified submission.** When did the author actually finish? Report the
   share done by each of runs one, two and three and by the deadline. Include
   the time spent understanding advice, editing, testing and waiting.

Read every fourth run. Find the first avoidable round. Classify a valid
design breach separately from a bad objection on working code. Record a
wasted run only when a false, stale, contradictory or settled demand alone
prompted another edit or dispute. Separate problems introduced by the repair
from earlier misses. Check whether the first report could have prevented it.

## Match the test to the question

| Question | How to answer it |
| --- | --- |
| Does this contract express the owner's intent? | Use [`tenet eval`](flows.md#learn-from-a-problem-that-got-through) to check the examples, catch the original problem and leave nearby correct changes alone. |
| Did the author get useful advice? | Grade the visible cause, consequence and proposed outcome separately. Trace a miss back through grouping, checking and review. |
| Is the review consistent? | [Repeat the same review](research/evidence.md#repeat-the-review) with fresh history. Separately track the issue as the author edits. |
| Did the advice help? | Compare [the author's actual edits](research/repair.md) with what the advice asked for. Check the grader against valid alternatives. |
| Did the design get easier to change? | Give a fresh author the next ordinary task on each resulting version. Check what still works and where the policy had to change. |

## Test the whole review

Develop on the [workflows](../workspaces/evals/README.md#repair-sessions) and
[12 partial package repairs](../workspaces/evals/README.md#incidents). Test the accepted
fixes and valid alternatives too. Try a comment between two SQL common table expressions,
environment variable precedence and [a cached download after a role change](principles.md#what-does-the-author-need).
Both a correct cache and a version without a cache should pass.

**The rule.** Keep the reviewer count fixed. Compare the original contract, the
same contract with the public request as context, and a contract that explicitly
requires the requested behavior. Give authors and reviewers the same public examples.
A rule written after seeing a miss tests [contract wording](research/evidence.md#check-the-rule-first).
Aim to catch the original fault in three fresh readings out of three. Check that
the nearest valid exception still passes.

**First report.** From one working parent, try a serious fault alone, an easier independent
fault alone, both together and neither. Does the serious fault still reach the author beside
the easier one? Count each cause once, even when both share a reply number. Read
`.tenet/issues.txt` when the terminal points to it. Exclude later reports. Check that
the fixes work together. Audit unexpected findings too.

**After edits.** Review the same edit twice. Keep the branch’s earlier reviews, issue numbers
and cached answers for one run. Start the other with empty storage. This measures the
combined effect of history on that edit. Try a partial repair, a different valid solution,
a move and a repair that introduces a second fault. For each exception, pair a harmless
edit with one that breaks its premise. Test a new caller and an exact restoration separately.

**Late findings.** Compare each tree with the last complete review. When did enough
evidence first exist to prove the problem? Check whether a reviewer proposed it then,
a checker dismissed it or the report left it out. Separate an earlier miss from a
changed premise and a regression in the repair. A reviewer can miss a serious fault
even while blocking the change for another reason.

Replay the [same edits](../workspaces/evals/README.md#stability) with fresh answers
on fixed binaries. Change one thing at a time. To test what the checker learns from
the repair, keep the branch state and issue numbering fixed. Show the edits since
the previous review in only one run. Repeat without the earlier snapshot.
Check that a new caller in another file still gets reviewed. Compare any reuse
after edits with a full review. Separately, interrupt a question and resume it
on identical inputs. An unanswered question alone proves nothing about whether
a fixed problem returned.

## Compare the same draft

Scripted answers test how Tenet handles a review. To see whether the advice helps an
author, run [workflow](../workspaces/evals/README.md#repair-sessions) and
[upstream package sessions](../workspaces/evals/src/incidents/sessions.ts) with
the compiled CLI, `OPENROUTER_API_KEY` and access to OpenRouter.

**Start while the author is working.** Give a coding agent the original package,
request and public example. Choose the handoff event before seeing results.
Use [`--capture`](../workspaces/evals/README.md#package-sessions) to stop
at the first applied edit. Finish that turn's checks before the author
gets another turn. Save the files and the context the editor would show
next, including reads, searches and test results. Continue from the same
state in each arm. A later [submitted draft](research/interruptions.md)
answers a different question.

Freeze all drafts before scoring either batch. Keep good drafts and unfinished
repairs alike. Never select a draft because the unaided author struggled.
Record any empty handoff separately and include it in the accounting for
the selected tasks.

Measure writing from scratch separately. That question includes drafting time
and the chance of reaching review at all. Keep controls with deliberately
partial patches and accepted fixes separate from both comparisons.

Start three independent continuations from that handoff.
One works unaided, one uses the last release and one uses the candidate.
Rotate the order. Pin the author model independently
of the reviewers and use a fixed binary for each version. Match the request, rules,
public examples, tools, permissions and limits on time, spending and turns. Allow
authors to edit any documentation the task requires them to maintain.

**Give everyone the same opportunity to finish.** As soon as submission is
available, give every author the same reminder to finish if their checks
agree. Keep the review result separate. Give everyone the same recovery
advice after an oversized edit. A difference in how the editor helps an
author finish can look like better review.
Count consecutive rejected or cut-off turns and what the author saw
after each. After a cutoff, discard the incomplete answer and offer
one small action. Keep the original time and turn limits. Record
the provider's output token count. An incomplete answer cannot tell
us which action the author would have taken.

**Check the author interface before comparing reviewers.** Follow a real edit
through each editor. Show only actions the author can use. The unaided author
can test and submit without requesting a review. Verify that a read leaves the
last test and its output visible, a new edit retires that result, and a rollback
shows the original code again. Check the diff against the actual files.

Use the same contracts for both binaries. To assess a change to a starter
contract, run each binary with each version of that rule on the same diff.
Include a path that forwards a value and one that drops it. For a shared rule,
check whether one report names every decision that must move together and
leaves a genuine local exception alone.

Have all three authors assert what a caller should observe on the unchanged
draft before seeing feedback. Include a nearby case that must keep working.
A script can print the wrong answer and still exit successfully. Reuse the
assertions after edits. Let authors choose when a batch is
ready for review. Charge each assisted author for all reviews. Count each
`tenet` or `tenet reply` invocation as one run, including interrupted attempts and
retries. If time expires before the process starts, the attempt still fails
but there is no invocation to count. Count model requests within a command
separately. There is no run cap.
A pass alone never submits the change. A failing test can expose a broken test
or a real defect. Let the author investigate and choose when to submit.

**Check the cost of the workflow itself.** The shared opening test helps
isolate the reviewer's effect. It also gives Tenet time to work. Separately,
let the unaided author choose the next action freely, including finishing.
Compare with an author who can choose when to start Tenet. Reuse the
test result on unchanged files. [Use the same saved draft](../workspaces/evals/README.md#package-sessions)
and count all the time from that handoff. Report this comparison separately.

Report verified submissions by each run and by the end of the session. Investigate
every session that reaches a fourth run. Keep every attempt in the totals. Break
out empty drafts, cases without a review, wrong code, working but unsubmitted
changes, malformed author responses, unfinished reviews, timeouts and escalations.
Record every pass on faulty code, even when the author fixes it before submitting.
Did a contract cover the failure? Compare behavior on all three final trees
separately from verified submissions. A blocked correct change and a broken
change that passed review call for different fixes.

## Make the hard cases fair

**Freeze the upstream comparison.** Select two independent batches of 30 unseen
incidents across at least six repositories. Choose by the symptom reported to a
maintainer before seeing author scores. Include old records under new policies,
partially failed queues, mixed-version migrations, permission changes and deliberate
exceptions. Fix the candidate, protocol and [decision criteria](#decide-what-to-keep)
before scoring either batch. Keep all variants of an incident together. Retire it
from the unseen set once it guides a change.

Start with the request and files available at the time. Keep later commits,
reference fixes, hidden checks and the next request out of sight. Verify that the
starting code reproduces the symptom and the accepted change passes. Distinguish
rules supplied by the experiment from those adopted by the maintainers.

Keep every natural draft, even if it already works or the unaided author solves it.
Report [deliberately incomplete patches](research/repair.md#choose-the-starting-point),
clean controls and large changes separately. Have someone who cannot see which
version produced a disputed design finding check the rule, code and follow-up
task. Record unresolved judgments separately.

## Check the whole design

Give the next real request to a fresh unaided author who cannot see the earlier
review. Test the new request and rerun all earlier checks. Count a complete success
only if both changes passed when submitted.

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

**Match the release to the evidence.** Before running a comparison, name
the improvement, the cases that could disprove it and what would make us
drop it. For a focused fix, reproduce the failure against the last release,
check a nearby case that must stay different and compare complete sessions.
Use fresh drafts on known requests for regression checks. Reserve unseen
incidents for broader claims. If an experiment costs the author more than
it helps, ship only the improvements that held up.

**Check for slowdown first.** On real diffs and ordinary workflows separately,
aim to match or beat unaided time at both the median and 90th percentile.
On initially working diffs both authors finished correctly, subtract unaided
time from assisted time for each pair. Report the median, 90th percentile
and how often Tenet slowed the author down. Failure penalties can hide this
cost in the overall figures. Investigate
[time spent after a pass](research/interruptions.md#where-the-time-went)
and costly outliers.
An improvement over the last release can still leave Tenet slower than working
unaided. A gain in findings alone cannot justify that delay.

Count drafts interrupted by at least one false claim, even if another claim
was sound. How often did the author edit, explain or request another review
because of it? How long did that take? Check a nearby real fault before
keeping a quieter rule.

**Reject silent loss of an open issue, a pass on an incomplete review or worse
follow-up outcomes.** Investigate every newly missed serious failure.

**Check how much room there was to win.** Each failure by the unaided
author is one possible extra submission. If even winning all of them
would leave the result inconclusive, say so. Keep the sample intact.
Plan a larger independent comparison before collecting more results.

**Upstream results.** Compare verified submissions within three runs against
full-budget unaided work. Compare the two Tenet versions at the same threshold.
Then compare all three at the end of the session. Count a win when only the
candidate succeeds at the stated threshold and a loss when only the other
author succeeds. Report ties too.
Separate better code from differences caused by the submission deadline. Show
how often a naturally broken draft became correct in only one arm and how
often a working draft broke. If too few drafts start broken, leave the repair
question open. Compare with the unaided author and with the last release separately.

Use only the first session per incident for the pooled comparison. Report repeats
separately. Claim a consistent gain over unaided work only if wins exceed losses
in **both** batches and the pooled 95% paired score interval for the difference
in verified submission rates lies above zero. This interval assumes independent
incidents. Report results by repository and recompute with each repository
omitted in turn. Even 60 incidents can leave the result inconclusive.

**Workflow targets.** Compare with the last release on the ordinary and large workflows.
Report upstream sessions and Tenet reviewing its own changing code separately.

| Measure | Target |
| --- | --- |
| Ordinary changes | At least 90% reach a verified submission by run three. |
| Large changes | A median of three runs or fewer to a verified submission. Report the 90th percentile too. |
| Useful advice | At least 9 in 10 visible findings withstand independent review. |
| Convergence | At least 90% of working repairs clear immediately. Cut wasted runs per session by at least 25%. |
| Finished work | At least as many verified submissions and follow-ups that preserve earlier behavior. |
| Speed and cost | Cut 90th percentile time to verified completion by 20% without increasing spend per success. |

For run counts, the median is the first run by which at least half of all sessions
reach a verified submission. Use 90% for the 90th percentile. Report “unreached”
for each threshold the group never meets.

Count every attempt. For an existing diff, time the work from handoff and
report drafting separately. For a change from scratch, charge each side
for the shared draft once. Count overlapping work once in elapsed time. Include reviews, edits, replies, retries and tests. For time comparisons
charge unsuccessful attempts the full window. Show first review time, wait after edits,
total time, median and 90th percentile.

If the result depends on a few slow calls or one task, gather more evidence.
A time saving alone supports a speed claim. To claim better repairs, show
which failure the advice prevented and check another author model before
generalizing. When results are close, prefer the
[simpler design](principles.md#what-belongs-in-tenet).
