---
type: strategy
title: Evaluation
description: How to measure whether an agent finishes sooner with Tenet while keeping quality comparable.
---

# Evaluation

**Choose the comparison before running the eval.** For a [release](#decide-what-to-keep),
compare the candidate with the version people use today. To measure the
value of [Tenet as a whole](#compare-the-whole-workflow), compare the
same author with and without Tenet. Start with a [real diff in review](#compare-the-same-draft).
Time work from scratch separately to see whether the rules helped before
the first edit.

## Compare the whole workflow

Run two independent sessions per request. Alternate which goes first.

| Author | What the author gets |
| --- | --- |
| Unaided | The original project, request, public examples and ordinary editing and testing tools. No Tenet contracts, skill, review actions or feedback. |
| With Tenet | The same starting material plus applicable rules, the review steps from the [agent skill](../skills/tenet/SKILL.md) and live reviews with the compiled CLI. |

When changing the skill, add the current release's instructions as a
third arm. Use the same compiled CLI and describe the same tools to both
assisted authors. Only the skill should tell them when to start review.
Record which section reached the author. Keep each draft and correction
together when splitting batches. Count them as two starts on one case.

Use a strong coding agent on both sides. We use [GPT-6.2 Sol at high
effort](../workspaces/evals/src/model.ts). Keep the released review
models fixed. Give both authors the same permissions, tools for editing
and testing, and limits on time, spending and turns. Let both look up
tests and docs from the parent revision. Keep later tests, hidden checks,
follow-up requests and reference answers out of their searches.

Inspect a typical request and the largest one before scaling a trial.
Which instructions, paths, examples and excerpts recur? Can the author
read the files the prompt suggests? Count repeated requests to open a
rule. Record sizes and rule paths without copying prompts. Compare the
titles with `tenet rules <path>`. Show how many changed files the
contracts covered alongside the review time.

When an author keeps reading, check [what left view](../workspaces/evals/README.md#inspect-a-turn).
Look for the first failing test, the first turn showing the code
eventually edited and the first attempted change. A read may recover
a lost definition or accompany a useful test. Count a saved turn only
when the author finishes the work in fewer turns.

To check onboarding, try the contracts from `tenet init` on the same
drafts and corrections. Compare them with the project rules separately.
Keep the unaided author free of both sets.

Use the same acceptance criteria on both sides. Take regression tests
from the parent revision. Try the unseen checks on the original code,
the upstream fix and a plausible partial repair. When a new check reveals
a difference, confirm the original request required it. If the upstream
fix also lacks the behavior, consider a follow-up. Verify that a working
answer to each follow-up can still pass the selected parent tests. If a
test requires behavior the request replaces, correct the selection and
report the rerun separately. Preserve the original scores.

A **verified submission** requires the author to submit within the budget
and pass independent checks for the request and prior behavior. With Tenet,
the exact submitted tree also needs a complete live pass. A review never
submits on the author's behalf. Report how often the code worked even when
the author failed to finish.

For package tasks, allow one correction of an incorrect submission.
Tell the author only whether the patch failed requested behavior,
existing behavior or both. Start from that patch with the same tools
and budget. Keep the first score. For time through correction, add the
actual durations of both attempts if the second passes. Charge two time
windows for work still unverified.

See [package sessions](../workspaces/evals/README.md#package-sessions)
and [workflows](../workspaces/evals/README.md#repair-sessions) for commands.
Run them with OpenRouter access and `OPENROUTER_API_KEY`. Save the model,
binary version, rules, skill wording and session records for each comparison.
[Earlier results](evidence.md) in which every author saw the contracts
measure a different question. Keep their original labels and scores.

If a turn or review ends in an access denial, stop launching jobs.
Keep completed trials, record which ones are missing and repeat the
comparison with working access. A partial batch cannot establish speed
or quality.

## Measure time

- **Count the whole attempt.** Include reading, drafting, tests, review,
  replies, rejected edits, retries and final verification. Show time to
  submission separately so slow grading is visible. For first submissions,
  charge failures the full time window, including timeouts, empty changes,
  escalations and incomplete reviews.
- **Show both distributions.** Report verified submissions out of all
  starts, median time and 90th percentile time for each author. A high
  failure rate can make both 90th percentiles equal to the deadline.
- **Compare matching successes too.** Where both finished, measure the
  time difference and percentage change on each task relative to the
  chosen baseline. Report the medians and how often the candidate was
  slower. A fast subset can hide losses elsewhere, so give the pair count.
- **Account for the wait.** Did the author test the caller as they first
  read the code? During review, distinguish writing a new test from running
  one or reusing its result. Count overlap once and include extra turns.
  A ten-second review alongside eight seconds of useful work costs two
  seconds of waiting. Aim for less than two seconds of median waiting
  on working diffs. Never invent a test to fill that gap.
  Label estimates of time saved separately from measured runs.
- **Trace delays.** Which call finished last? Separate concurrent copies
  of one request from retries. Count rejected edits on both sides and
  [turns after a pass](research/interruptions.md#would-an-instant-review-have-been-enough).
  Did the author submit, edit again or investigate a failed check? Try
  that assertion on the parent, the upstream fix and both submissions
  before calling the extra work unnecessary.
- **Report actual spending separately.** Include both author and reviewer
  calls, even if the change never passed. Report the total for each
  author. Faster work can justify extra spend.

## Check the whole design

Run follow-ups only from verified first submissions. Give a fresh author
the next request. Keep that side's workflow, including a fresh review
of the next diff on the Tenet side.

Rerun the earlier checks alongside the new ones. Count a completed pair
only if both requests pass. Show cumulative time and cost from the first
request. A submission that already satisfies the follow-up needs no extra
work. Count those cases separately. A failed first request leaves the
pair unfinished. Charge both time windows and only the money spent.
Where there are multiple follow-ups, each starts from the first submission.
Count the initial work once in total spending.

For a [retry migration](goals.md#choose-the-design-you-want-to-keep), try
two follow-ups on separate copies of the same submission.

- Change the retry limit. Count actual sends during an outage. Check that success stops retries.
- Make password resets fail immediately. Check that queued receipts still retry.

Accept any implementation that meets the requirements. If one author
finishes sooner, look at what they had to change before crediting the
design. The next author also had access to that side's tools.

## Measure convergence

Count each invocation of `tenet` or `tenet reply`, including
interruptions and retries. Count model requests separately. A deadline
reached before launch still costs the session but adds no invocation.

1. **First working repair.** For a faulty change, find the first reviewed
   repair that passes independent checks. Did that exact tree clear
   immediately? Record changes that never reached a working repair.
2. **Verified submission.** Report the share of all starts verified by
   runs one, two and three and by the deadline. Count sessions that
   never reached review. For the median and 90th percentile, report
   “unreached” if too few authors finished.

Read every fourth run. Look for the first avoidable delay. A false,
stale or contradictory demand can cause a needless edit. A valid design
finding can require real work even on a change that passed every test.
Compare the report the author saw with the review history. Did grouping
hide an owner's decision? Did the author repeat a rejected argument?
Could the first report have prevented another round?

## Decide what to keep

**Release a demonstrated improvement over the current version.** Faster
verified work with equally dependable reviews is enough. Beating unaided
Sol High consistently remains a long-term goal.

1. Name the benefit and the failures that would rule it out. Pin both
   versions and run the same tasks with the same budgets and checks.
   Alternate which goes first. Test the workflow people will actually use.
2. For a fix, reproduce the failure on the old version and check a nearby
   valid case on both. Repeat timings to distinguish a gain from ordinary
   variation. Measure complete sessions to claim faster submissions.
   If you timed only the final checks, limit the claim to that step.
3. Check verified submissions, known catches, false alarms, extra rounds
   and slow cases. Investigate new losses, especially serious faults.
   Hold a change that saves time by missing work. A small sample cannot
   establish equal quality across projects.

**Track the [whole workflow](#compare-the-whole-workflow) against unaided
Sol High.** Use these goals to choose what to improve next.

| Measure | Goal |
| --- | --- |
| Speed | First get within 5% of unaided median time at comparable quality. Aim to beat it by 10%. Include failures in both medians. |
| Slow cases | Avoid a material slowdown at the 90th percentile. Investigate a rise of 10% or more and inspect costly outliers even when the overall figure improves. |
| Quality | Keep verified submission rates and successful follow-ups comparable. Investigate every newly missed serious fault. Credit extra time only for a demonstrated benefit. |
| Convergence | Aim for one review on clean changes, two for a repair and fewer than 10% reaching a fourth. Clear at least 90% of first working repairs immediately. |
| Interruptions | At least nine in ten visible findings should withstand independent review. Check a nearby real fault before keeping a quieter rule. |

Show results by batch and repository. Count a win when only the Tenet
author finishes correctly, a loss when only the unaided author does.
Separate tasks both finished from those neither finished. Inspect each
loss. Did the code fail, did a review block good work, or did the author
run out of time?

Audit every pass on faulty code, even when the author fixed it before
submitting. Keep a proven violation open until settled. Never accept a
pass on an incomplete review or silently lose an issue to improve a number.

For a general speed claim, look for a gain in both fresh batches and
check whether it survives leaving any one repository out. For a separate
claim of consistently better repairs, show which faults the review helped
fix. Require more wins than losses in each batch and a pooled 95% paired
score interval for the difference in verified submission rates above zero.
That interval assumes independent incidents. Check another author model
before generalizing. Even 60 tasks can leave the result open.

## Make the hard cases fair

For a general claim, select two batches of 30 unseen upstream changes
across ten repositories. Include ordinary edits and changes that cross
module boundaries. Pin the requests, checks, model, binary, contracts,
skill and [goals](#decide-what-to-keep) before scoring either batch.
Use only the first session per task for the
main comparison. Report repeats separately. Retire a task from the unseen
set once it guides a change.

Choose by the symptom a maintainer could have observed. Verify the starting
code reproduces it and the accepted change passes. Test valid alternatives.
If the request admits two readings, exercise both owner decisions. Keep
the original score when clarifying a case. Label rules written for the
experiment separately from rules the maintainer actually adopted.

When a request names a standard, run its example against the reference
implementation and the pinned project. If they disagree, say which result
the caller needs. Run the clarified request separately with the same tests.

Check the expected result itself. An accepted patch can pass its tests
and still lose a letter or drop a record. For a formatting change, strip
the markup and compare the words. If a check rewards data loss, replace
it with a case that still fails on the original bug. Report the old score
and run the new test separately.

For [rules from repository history](../workspaces/evals/README.md#rules-from-repository-history),
use only evidence from an earlier release. Freeze the rules before choosing
later PRs. Check that each rule covers the changed paths. Include a change
that keeps the rule.

Report real package work, supplied diffs, deliberately partial repairs,
accepted fixes and Tenet's own self-review separately. Keep reviews of
existing code (`tenet --all`) separate from diff reviews.

## Compare the same draft

Each [review case](../workspaces/evals/README.md#review-a-pull-request)
pairs a real PR draft with its correction on the same parent. Keep the
request, tests and rule fixed. Hide the review thread. Show the corrected
source only in the control. Cite the rule's source and label any rule
written after reading the review. Knowing the fault can bias its wording.

Tell both authors the change may already work. Leave them free to edit,
test and finish. Inspect every interruption on the control. Compare
drafts and corrections separately. Keep the 60 implementation tasks
in sets 19 and 20 as a separate regression suite.

| Question | What to check |
| --- | --- |
| Did a contract cover the defect? | Check both the selected paths and the promise the contract makes. Mark unclear obligations separately. A rule about resetting a parser between documents may say nothing about rendering code. |
| Did Tenet spot it? | Review the untouched draft. Check that the visible finding explains the cause and consequence. Report misses on covered defects separately from gaps in the rules. |
| Did feedback help? | Compare the first reviewed patch with the submission. A title may have helped before review. Check that the finding reached the author before they identified the failure and that the repair worked. |
| Did good work get through? | Count unchanged submissions and edits before and after feedback. Inspect why each edit happened. Separate unnecessary edits, broken code and unfinished reviews. |
| Did a finding reveal a gap in the checks? | Try the input on the parent, the upstream correction and both submissions. Distinguish a new regression from an existing limitation. Keep discoveries as follow-ups and the original scores intact. |

Keep every failed hidden check in the task score, even outside the rules.
A separate, reproducible finding counts as useful evidence. It cannot
stand in for catching the named fault. Measure [clearance](#measure-convergence)
and [time through verification](#measure-time) separately.

For an agent-written diff, give both authors the same neutral starting
edit. Capture it without contracts, skill text or
review feedback. A shared patch made with Tenet can give the unaided
author part of the benefit before timing starts.

Choose the handoff point in advance. Freeze the draft and available test
results before scoring either continuation. Keep clean, faulty, unfinished
and empty drafts in the accounting. Time the work from handoff. Show
drafting separately. These results help explain the cost of finishing
a diff. They cannot measure the effect of contracts on the first edit.

Let both authors rerun a saved test after editing. An edit retires the
old result. For a hidden failure, confirm the author's own check passed
on that tree and an independent check failed.

## How to iterate

1. Start with an expensive decision in the [saved results](evidence.md).
   Read the exact prompt, report and tools the author received. Count
   lookups, rejected turns and repeated checks. Was the editor asking
   for an action the author couldn't take?
2. Change one thing on known cases. Pair the failure with a nearby
   working change. To test the skill, keep the binary and rules fixed.
   For a change to timing, keep the author instructions fixed too.
3. Try a new caller, a different order or [one intervening event](research/next-case.md).
   Check whether an exception still holds. Read the visible finding,
   including any correction, before crediting the review.
4. Drop a change that adds work without a demonstrated benefit. Use
   fresh requests to judge the combined workflow. Keep earlier results
   when the editor or grader changes. Label replays separately.

## Match the test to the question

| Question | How to answer it |
| --- | --- |
| Does this contract express the owner's intent? | Use [`tenet eval`](flows.md#learn-from-a-problem-that-got-through) to check the examples, catch the original problem and leave nearby correct changes alone. |
| Did the author get useful advice? | Grade the visible cause, consequence and proposed outcome separately. Trace a miss back through grouping, checking and review. |
| Is the review consistent? | [Repeat the same review](research/evidence.md#repeat-the-review) with fresh history. Separately track the issue as the author edits. |
| Did the advice help? | Compare [the author's actual edits](research/repair.md) with what the advice asked for. Check the grader against valid alternatives. |
| Did the design get easier to change? | Give a fresh author the next ordinary task on each resulting version. Check what still works and where the policy had to change. |

## Test the whole review

Use [workflows](../workspaces/evals/README.md#repair-sessions) and
[partial repairs](../workspaces/evals/README.md#incidents) to diagnose
specific review failures. Test the accepted
fixes and valid alternatives too. Try a comment between two SQL common table expressions,
environment variable precedence and [a cached download after a role change](principles.md#what-does-the-author-need).
Both a correct cache and a version without a cache should pass.

**The rule.** Keep the reviewer count fixed. Compare the original contract, the
same contract with the public request as context, and a contract that explicitly
requires the requested behavior. Give authors and reviewers the same public examples.
A rule written after seeing a miss tests [contract wording](research/evidence.md#check-the-rule-first).
Aim to catch the original fault in three fresh readings out of three. Check that
the nearest valid exception still passes.

**Optional evidence.** Before changing the CLI, replay a slow review or a
miss in the evals. Start each run from the same history. Keep the assignment,
model, tools and checker fixed. Try the usual question, then add a
[location](research/evidence.md#check-the-rule-first) or the lines themselves.
Handpicked hints only diagnose the problem. If neither helps, stop there.

Can a [simple search](research/selection.md) find those lines without knowing the answer? Check what
it found and what reached the reviewer. Give any ranking model the same
candidates and space as the simple method. Include a guard that disproves
an apparent fault. On fresh diffs, count selection time and check whether
authors wait less or fix more while preserving valid findings. Test changes
to the author’s instructions separately.

An upstream fix can pass the target check and still break a different
caller. Reproduce each objection on the parent, draft and correction.
Score the original defect separately from additional catches. Keep a
correct symptom with an incorrect explanation visible. Count each
affected PR once when deciding whether the result transfers.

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
