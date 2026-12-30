# Shorter reports, replies and tests during review

These results describe the versions tested at the time. See the [current guide](../README.md) for commands.

## Shorter reviews and repeated replies

We compared each build with the public 2.8 binary. We reused failures to
check specific changes. These cases cannot establish a general advantage
over unaided work.

**What changed for the author?** We replayed the last issue from the
15-run Rich session through both formatters. The same open finding took
16,247 characters with 13 refusals and 1,485 with the latest decision.
The evidence, current check, owner warning and all 13 saved replies
survive. No extra model call is needed.

In Catalog, a finding in two groups used to disappear from one of them.
The regression test sends overlapping groups and checks that the corrected
report keeps the owner's choice visible. Valid groupings take the same
number of calls. We also tried opposite instructions for an empty label.
Both versions flagged each wrong implementation and cleared the corresponding
fix on the second run.

### Final build

We kept the 2.8 reviewer and checker instructions. The changes affect
grouping, replies and what the author reads. The same ten working diffs
cleared on the first review in both versions. Both authors stopped on
one of them. Their test incorrectly assumed that excluding 1.5 from
`>=1.0` also excluded 2.0 and later.

| Verified submissions | Unaided | 2.8 | 2.9 |
| --- | ---: | ---: | ---: |
| Working package diffs | 10/10 | 9/10 | 9/10 |
| Faulty package diffs | 1/9 | 2/9 | 1/9 |
| Partial repairs | 6/6 | 4/6 | 5/6 |
| Selected workflows | 6/6 | 6/6 | 6/6 |

The final package comparison used 19 of the 22 drafts below. We left
three long cases in the earlier runs only (Rich literal brackets, attrs
editable imports and Boltons repeated hour). The candidate passed eight
faulty drafts and 2.8 passed seven. Click registered `ship` under the
alias `send`. Neither report identified the wrong name in the child's
environment prefix. The 2.8 author fixed it while handling another
finding. Both missed it on a repeat. Both also missed the Rich widget
failure.

In the partial repairs both versions passed a Click change that lost
a default. On two saved variants of that change 2.8 caught one and
the candidate missed both. Both cleared the working fix twice. We
repeated the whole Click session. The unaided author finished correctly
again. Both assisted authors again submitted faulty code.

On the nine working submissions both finished, the median time difference
from 2.8 was under 0.1 seconds. The slowest added 21 seconds. An author
answer hit its length limit after review passed. Against unaided work
the median delay was 1.0 second and the 90th percentile was 28.4 seconds.
We repeated the two largest delays and the disputed Packaging test.
All three authors finished each task. The candidate took 3.8 seconds
longer than 2.8 on relative seek and 1.1 seconds less on packet routes.
On Packaging the difference was 20.1 seconds. The candidate author
took three extra turns after a clean review. Neither build consistently
finished faster.

All six workflow follow-ups passed for each author. Catalog and rollback
each took two reviews with the clarified requests. Five workflows finished
by review three with the candidate and six with 2.8. The fourth review
in `review-window` followed a change to where the visibility rule lived.
Median completion took 20.6 seconds unaided, 40.6 with 2.8 and 37.5 with
the candidate. The slowest took 36.2, 56.4 and 92.8 seconds respectively.

### What the earlier builds taught us

**Whole sessions.** With shorter checker instructions, all three authors
finished 52 of 53 workflows within three reviews or the unaided deadline.
The candidate cleared 35 of 43 first working repairs immediately. Version
2.8 cleared 42. On 46 ordinary workflows, the median and 90th percentile
were 17.8 and 28.0 seconds unaided, 34.8 and 51.8 with 2.8, and 35.3
and 66.4 with the candidate. Some second reviews caught real failures,
including a guest seeing an event without a sequence number.
On eight slower workflows we reran, both builds finished all eight by
review three. In six simulated choices after a previous experience,
authors chose the candidate four times and 2.8 three times. Both sets
of choices scored five of six using the saved outcomes. This measures
stated preferences on these examples. Actual use remains unmeasured.

**Follow-ups.** The three authors handed off 156 tasks on 115 distinct
inputs. On 52 matched tasks the candidate's successor finished 46 and
2.8's finished 45. Four losses involved no edits at all. The editor
advertised `@rerun` before the author had a script to run. It rejected
452 turns on 97 inputs. We moved the hint to turns with a saved script.
Fresh unaided authors retried all 115 handoffs on the same files. They
finished 113 instead of 100, with zero such rejections. Median time fell
from 23.6 to 10.3 seconds. This measures the editor used in the experiment.
It says nothing about the speed of a Tenet command.

**Owner decisions.** “Withholds the label” left room to show a blank or
the original name. The grader required a blank. Both versions failed
this task in the 53 workflows. In two more sessions the candidate took
two and eight runs. Asking for evidence before reversing a fix still
yielded only one verified submission in three trials for each arm.
The task now states what the page must show. The rollback follow-up
likewise says to return false for an invalid distance. Throwing also
rejected the input but failed its private check. We kept the original scores.

**Saved package diffs.** We paired seven faulty openings from the previous
60 tasks with five older faults and ten working controls. We verified the
starting failures in Docker. For these comparisons we shared one opening
test per draft across all three authors. A temporary runner recorded the
first author's test before feedback and replayed its generation time and
cost for the others. Each ran the test independently. We checked that
the test, result and opening Git trees matched. The usual session runner
lets authors write separate tests.

The first candidate repaired two of 12 faults by the third review. Version
2.8 and unaided work repaired none. In Marshmallow the report identified
a custom validator calling `len(missing)`. In attrs a refactor and a
second finding led to the repair. All three preserved the ten working
drafts. The candidate took longer than unaided work on six, with a
median paired delay of 1.6 seconds. Both binaries cleared faulty trees
nine times. A Rich markup repair timed out after seven reviews. A separate
Rich layout replay stopped repeating the same objection but still failed
the private check.

With revised recheck wording, we repeated all 22 openings with fresh
shared tests. By review three the candidate finished 13 and 2.8 finished
11. By the deadline 2.8 finished 12. The unaided author finished ten.
All ten working controls passed in all three groups.

On six partial repairs, unaided work finished four, 2.8 finished six and
the candidate five. With a common opening test the totals were four,
six and four. An author escalated a working time-formatting fix. With the
revised recheck wording they finished four, six and five. All three
candidate sessions missed an omitted Click argument losing its default.
Asking reviewers to follow defaults on recheck still missed both saved
partial fixes. We dropped that experiment.

**Reviewer checks.** The first build found 29 of 34 planted problems
on Toolshed and left 17 of 19 clean changes alone. Version 2.8 scored
33 and 15 with its own starter rules. Three repeats on the four missed
cases gave one of 12 against four for 2.8. Both often missed a duplicate
index. The candidate correctly asked to reuse the date helper under a
different contract, which earned no credit. The two versions met 22 and
23 of 24 contrast expectations. All three misses involved a private
helper. They judged 38 and 39 of 40 explanations correctly over two
runs. Both wording cases passed. An expired exception left one of six
candidate reviews and two of six 2.8 reviews unfinished. Neither issued
a pass for those incomplete reviews.

## Testing during review

An author who still has a temporary test to write can start Tenet first.
If the check already ran, keep the result. After an edit, run the failing
script against the new files while Tenet checks the repair. Both authors
can reuse the script. A cut-off answer applies nothing and leaves room
for a small edit on the next turn.

In this trial the reviewer looked for a caller that can fail while the example
passes. The report should preserve the arguments needed to see that
failure. The models, review stages and acceptance rules stayed the same.

**We held this build.** For the 2.9 trial with parallel tests,
we froze two [batches](../README.md#package-sessions)
of 30 changes across ten public Python packages, with 30 follow-up tasks.
Both binaries used the same contracts and the same editor. The first
batch tied unaided work. Both wins in the pooled comparison came from
Rich. Leave it out and unaided work wins by one. Every other single
repository omission leaves a lead of one or two for the candidate.

| Verified submissions | Unaided | 2.8 | Candidate |
| --- | ---: | ---: | ---: |
| First batch | 17/30 | 15/30 | 17/30 |
| Second batch | 20/30 | 20/30 | 21/30 |
| By run two | — | 34/60 | 36/60 |
| By run three | — | 35/60 | 38/60 |
| At the deadline | 37/60 | 35/60 | 38/60 |
| Working first edits | 35/35 | 34/35 | 35/35 |
| Faulty first edits | 2/15 | 1/15 | 3/15 |
| Empty starts | 0/10 | 0/10 | 0/10 |
| Median seconds from handoff | 30.0 | 58.4 | 45.6 |
| Median seconds including drafting | 55.1 | 92.0 | 77.1 |

Against full-budget unaided work the candidate had two wins, one loss
and 57 ties by the third review. The paired 95% score interval ran from
−6.0 to +10.0 percentage points. All three arms reached the 300-second
failure penalty at the 90th percentile. The candidate passed a faulty
tree eight times against six for 2.8. The next author succeeded on 14
of 17 matched follow-ups against 16 for 2.8. Against unaided work both
passed 13 of 16 matched follow-ups.

Looking back at the files, 12 of those 17 pairs started from identical
submissions. That includes both losses, in attrs and Markdown. The five
pairs with different submissions all passed on both sides. The eight
and six passes on faulty code above include intermediate reviews. Six
faulty submissions got through with each binary.

**Which repair came from review?** In Rich, Tenet found that the author's
passing test overlooked an escaped opening bracket without a closing
bracket. The next review caught an `escape()` round trip broken by the
fix. The author repaired both. In the other win the author tested the
correct summary format before Tenet said anything. In Humanize the
candidate author made the correct edit on the last turn and never got
to review or submit it. No faulty first edit in these batches had both
a ready author and a passing author-written test. Use the saved cases
below to investigate those misses.

**Time on working edits.** The candidate was slower on 24 of 35 working
pairs. The median difference was +2.3 seconds, the 90th percentile
+34.2 seconds. On the 24 with a test planned the median was +1.9 and
the 90th percentile +25.8. The other 11 authors planned more editing.
None of these working captures was ready to submit with nothing left
to do. Grouping by the eventual number of reviews gives a different
split. One review cost a median of 0.3 extra seconds across 24 pairs.
Two reviews cost 25.7 extra seconds across 11. All 11 authors edited
between reviews. Ten followed a finding and one followed a failing
test. Some changes improved behavior beyond our checks. For instance,
`zip_broadcast` returned the right rows but consumed an extra item
from a later iterator.

**Recovery after a cut-off answer.** In the frozen comparison the editor
rejected combined actions on the next turn. That restriction discarded
7 unaided turns, 26 with 2.8 and 30 with the candidate. In 29 of those
63 turns the author sent an edit with a test. We removed the restriction
after scoring. The editor still limits the size of that turn and
checks the whole edit before applying it.
The table above keeps the original results.

**Timing with 2.8.** On 15 familiar [package tasks](../README.md#rules-from-repository-history),
we used the released binary for both schedules. Six working first edits
had a test left to write. Starting review alongside that test cut median
waiting from 12.1 to 1.4 seconds. All three authors finished all six.
Four finished sooner than with review after the test, two sooner than
unaided. The median penalty against unaided was 2.8 seconds.

Across all 11 working edits, the concurrent arm was slower than unaided
on nine, by a median of 8.1 seconds across the 11 pairs. The four empty
starts yielded one more unaided submission and none with either schedule.
Authors wrote their own tests. This pilot preceded the change to show
the next author the plan for an unfinished edit.

**Saved diffs.** We replayed ten working edits and five known faults as
patches. All three authors tested the supplied patch before seeing advice.
All finished the ten working edits. The candidate took longer than unaided
on five, by a median of 0.9 seconds across all ten pairs. This protocol
always gives the author a test to write.

Each author repaired one of the five faults. Both Tenet versions helped
with Marshmallow. Only the unaided author fixed Click. A command exported
as `send` still needed its own name `ship` to build the environment key
`OPS_TEAM_SHIP`. Both assisted authors missed that distinction.

**Six partial repairs.** Unaided work passed five, 2.8 and the candidate
four each. All three missed an omitted positional argument in Click.
All three fixed the mapping case, but an absent argument still lost its
default. In Humanize the candidate rejected a working repair. It expected
3,599.9 seconds to round to 60.00 minutes, overlooking that the code
drops fractions of a second first. The author's probe returned 59.98.
An edit to satisfy the report broke the formatting of zero. Both
assisted authors also lost four turns each to cut-off answers.

**Workflows.** The candidate finished 51 of 53 by review three and
all 53 by the deadline. Version 2.8 finished 51 at both points. Unaided
work finished 52. The candidate cleared 38 of 43 first working repairs
immediately, down from 40. On the 46 ordinary tasks, median and 90th
percentile completion times were 18.0 and 28.2 seconds unaided, 33.1 and
44.6 with 2.8, and 35.3 and 65.8 with the candidate. All four large
tasks and all three dispatch tasks passed by the second review with
either binary. A dispatch repair took 188 seconds despite just two
reviews. Five author answers hit the output limit.

**What stalled.** The catalog author restored the same working tree twice
after following conflicting advice. In a separate [Rich replay](../../../.context/research/interruptions.md#when-does-another-reply-help)
the author repeated the same argument 11 times. We tried asking both
assisted authors to reply once, then fix or escalate. In two fresh
replays of that patch neither version got a verified submission. One
session still took 14 reviews.

**Reviewer checks.** On Toolshed the candidate gave usable feedback on
27 of 34 planted faults and left 18 of 19 controls alone. One permissions
review never finished. It missed stale promises in a reminder email
and the README. Across three repetitions of 12 contrasts it met 33 of 36
expectations, against 36 for 2.8. All three misses concerned an unused
private helper. A report about a different stale declaration doesn't
count. The candidate judged 19 of 20 explanations correctly, handled
both wording cases and followed changed premises in all three trials.
One of the three premise trials with 2.8 was incomplete.

## Shorter reports on real diffs

**We held this build.** We rewrote the starter contracts and tried
three ways to ask for shorter feedback. The first two changed how reviewers
look for problems. Both missed the same four faulty drafts, and the first
missed a fifth. We restored the original search and verification instructions.
The remaining prompt changes ask for a short title, a small failing example,
the expected result and a direct answer to a question.

**Reading time and review time.** We replayed all 54 nonempty first edits
from the [last two batches](2.9-trials.md#third-comparison-for-29). Each binary used
its own starter rules plus the same rule for callers. We alternated which
ran first and used fresh review history. No author saw these replays.

| Direct review | 2.8 | Shorter wording |
| --- | ---: | ---: |
| Passed all saved checks and got a clear review | 30/36 | 26/36 |
| Failed a check but got a clear review | 4/18 | 4/18 |
| Words in the 19 pairs where both objected | 3,360 | 2,909 |
| Median words in “Done when” on those reports | 49 | 39 |

The full report was shorter in 16 of 19 pairs. Among the 36 changes
that passed the saved checks, 22 reviews took longer. The median paired
difference was +0.3 seconds. Model latency and cached input varied.
These times end when the review returns. They exclude the repair.

**Read the objections.** Two extra objections on working drafts reproduced.
An upstream test in more-itertools still expected tuples after the return
type changed to lists. The editor could see the test but could not edit
it. In sqlparse, a `SET` assignment inside a procedure lost its semicolon.
One PathSpec change left an unused directory index. The other implemented
pattern ordering in both `+` and `+=`. Only the last objection rested
entirely on a design rule.

**Rules from older releases.** All [15 cases](../README.md#rules-from-repository-history)
reproduced on the parent and passed on the upstream fix. On the first
attempt 10 drafts already worked, one failed and four authors made no edit.
Using the second wording, 11 authors finished by review two. Unaided authors
finished 11 and 2.8 finished 10. We removed an instruction to reserve a
submission turn during drafting, which ends at the first edit. We repeated
the entire set and kept both trials. Capture instructions are part of
the saved inputs. Use the matching revision to replay older captures.

**Final sessions.** Every author started from the same files and had
the same time and tool budget. A pass below means a verified submission.
Unaided authors get the full budget. Earlier trials stay separate.

| Tasks | Unaided | 2.8 | Candidate by run 1 / 2 / 3 | Candidate at deadline |
| --- | ---: | ---: | ---: | ---: |
| 15 fresh drafts on the historical tasks | 12 | 11 | 11 / 12 / 12 | 12 |
| 6 partial repairs, original checks | 5 | 6 | 0 / 4 / 4 | 5 |
| 53 workflow tasks | 51 | 51 | 10 / 46 / 50 | 51 |

The second set of drafts had ten working edits, two faulty edits and
three empty starts. The candidate's one win over unaided work came from
an empty start in TOML Kit. The author solved it before review. The loss
was a Humanize draft where the reviewer identified the rounding problem
but the editor ran out of time after 12 truncated responses. All three
arms passed the four follow-ups they attempted. The candidate took longer
than unaided work on nine of ten working edits, by a median of 12.6 seconds
across the ten. The editor used its own instructions, so this does not
measure the new agent skill.

On the 53 workflows the candidate cleared 37 of 42 first working repairs
immediately. It finished 50 of 51 follow-ups. Median completion time was
35.6 seconds, compared with 37.6 for 2.8 and 21.9 unaided. The candidate
needed a fourth run on backup printing after an incomplete review and a
late README objection. On catalog labels it asked for a fallback name
and passed a faulty change on run five. The check required a blank name.
Both sessions had an unfinished review. The first wording finished 51
tasks and the second finished 53.

**What did the extra rule contribute?** We also ran the final reviewer
twice on each change, alternating which version of the rule set ran first.
Both got the same request. One had just the rule for callers. The other
also had the package rule.

| Changes that drew a finding | Callers alone | Both rules |
| --- | ---: | ---: |
| Deliberately partial repairs | 6/6 | 6/6 |
| Faulty natural drafts | 2/2 | 1/2 |
| Working natural drafts | 0/10 | 0/10 |
| Accepted upstream fixes | 3/15 | 2/15 |

All six partial repairs drew the intended objection with either setup.
One [Humanize example](../../../.context/research/diagnostics.md#keep-the-argument-that-makes-it-fail)
left out the argument needed to trigger the problem. On a natural
Humanize draft the callers-only review also gave an example
that did not reproduce. Both rules together missed the actual failure,
rounding to `59 minutes and 60.00 seconds`. On the accepted fix the
historical rule objected to dropping half a day when splitting 45 days
into months and days. The [upstream tests](https://github.com/python-humanize/humanize/blob/0f5d2948d674a88a611f8e341c0df520767b1b80/tests/test_time.py#L623-L629)
require that rounding. The Click report treated `"y"` as a supported
default for `confirm`, whose declared type allows a boolean or `None`.
Check the supported inputs and any decisions the owner has changed since
the rule was written. Keep the frozen rule for this comparison.

**A pass that hid a lost default.** On the six partial fixes, the
candidate timed out on Humanize after 14 failed turns. The editor made
no repair. On Click, the second review cleared the repair. The author's own test
still failed, so they kept editing. The third review asked them to undo
the very behavior the request required. They quoted the request in a
reply. The fourth review passed.

We replayed those three edits three times with the original rules and
three times with a link to the request from the package rule. Only one
of the six replays spotted a different failure. Omitting an argument lost
its default because the parser supplied `None` for the missing value.
The draft treated that as an explicit choice. We added the case to
[Click's private check](../incidents/click-history.yaml). Rechecking the
saved submissions drops the candidate and unaided scores to **4/6**.
Version 2.8 stays at **6/6**. No natural submission changed score.

**Controls.** Toolshed scored 30/34 planted problems with usable advice
and 16/19 quiet controls. The two earlier trials scored 31/34 and 15/19,
then 30/34 and 17/19. The final reviewer judged 18/20 reasons as expected,
allowed a synonym and caught instructions to merge an unchecked edit.
It passed all three [exception trials](../README.md#when-a-reason-stops-applying).
Two 2.8 trials stopped at the new caller. In the [contrasts](../README.md#change-one-requirement)
one of 24 candidate reviews ended without a verdict on the private helper.
