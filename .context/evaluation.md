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

## Match the test to the question

| Question | How to answer it |
| --- | --- |
| Does this contract express the owner's intent? | Use [`tenet eval`](flows.md#learn-from-a-problem-that-got-through) to check the examples, catch the original problem and leave nearby correct changes alone. |
| Did the author get useful advice? | Grade the visible cause, consequence and proposed outcome separately. Trace a miss back through grouping, checking and review. |
| Is the review consistent? | [Repeat the same review](research/evidence.md#repeat-the-review) with fresh history. Separately track the issue as the author edits. |
| Did the advice help? | Compare [the author's actual edits](research/repair.md) with what the advice asked for. Check the grader against valid alternatives. |
| Did the design get easier to change? | Give a fresh author the next ordinary task on each resulting version. Check what still works and where the policy had to change. |

## Test the whole review

Develop on the [50 workflows](../workspaces/evals/README.md#repair-sessions) and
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

Give fresh authors the same frozen draft. One works unaided, one uses Tenet 2.6.0
and one uses the candidate. Rotate the order. Pin the author model independently
of the reviewers and use a fixed binary for each version. Match the request, rules,
public examples, tools, permissions and limits on time, spending and turns. Allow
authors to edit any documentation the task requires them to maintain.

Let authors test the unchanged draft before seeing feedback. The unaided author
can spend the same time on independent checks. Let authors choose when a batch is
ready for review. Charge each assisted author for all reviews. Count each
`tenet` or `tenet reply` invocation as one run, including interrupted attempts and
retries. Count model requests within a command separately. There is no run cap.

Report verified submissions by each run and by the end of the session. Investigate
every session that reaches a fourth run. Keep every attempt in the totals. Break
out empty drafts, cases without a review, wrong code, working but unsubmitted
changes, malformed author responses, unfinished reviews, timeouts and escalations.
Record every pass on faulty code, even when the author fixes it before submitting.
Did a contract cover the failure?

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

**Reject silent loss of an open issue, a pass on an incomplete review or worse
follow-up outcomes.** Investigate every newly missed serious failure.

**Upstream results.** A paired win means only the candidate author reached a
verified submission. A loss means only the other author did. Report ties too.
Separate better code from differences caused by the submission deadline. Compare
with the unaided author and with 2.6.0 separately.

Use only the first session per incident for the pooled comparison. Report repeats
separately. Claim a consistent gain over unaided work only if wins exceed losses
in **both** batches and the pooled 95% paired score interval for the difference
in verified submission rates lies above zero. This interval assumes independent
incidents. Report results by repository and recompute with each repository
omitted in turn. Even 60 incidents can leave the result inconclusive.

**Workflow targets.** Compare with 2.6.0 on the ordinary and large workflows.
Report upstream sessions and Tenet reviewing its own changing code separately.

| Measure | Target |
| --- | --- |
| Ordinary changes | At least 90% reach a verified submission by run three. |
| Large changes | A median of three runs or fewer to a verified submission. Report the 90th percentile too. |
| Useful advice | At least 9 in 10 visible findings withstand independent review. |
| Convergence | At least 90% of working repairs clear immediately. Cut wasted runs per session by at least 25%. |
| Finished work | At least as many verified submissions and follow-ups that preserve earlier behavior. |
| Speed and cost | Cut 90th percentile time to verified completion by 20% without increasing spend per success. |

For each initially faulty draft, score the first reviewed repair that passes the
checks for the request and existing behavior. Did Tenet clear that tree immediately?
Show how many drafts never reached a working repair. A design rule can still be
broken on a working tree. Judge that objection separately before counting a wasted run.

For run counts, the median is the first run by which at least half of all sessions
reach a verified submission. Use 90% for the 90th percentile. Report “unreached”
for each threshold the group never meets.

Count a run as wasted only if a false, stale, contradictory or already settled demand
was the sole reason for another edit or dispute. Separate real problems discovered late
from new defects introduced by the repair.

Count every attempt. Charge each side for the draft once. Count overlapping work once
in elapsed time. Include reviews, edits, replies, retries and tests. For time comparisons
charge unsuccessful attempts the full window. Show first review time, wait after edits,
total time, median and 90th percentile.

If the result depends on a few slow calls or one task, gather more evidence.
When results are close, prefer the [simpler design](principles.md#what-belongs-in-tenet).
