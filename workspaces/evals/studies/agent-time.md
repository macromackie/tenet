# Timing the whole change with Sol High and Haiku

These results describe the versions tested at the time. See the [current guide](../README.md) for commands.

## Helping the author finish

We repeated sets 19 and 20 on ten Python packages. Sol High started from
the same parent on both sides, alternating who went first. We ran up to
four pairs at once. These are known tasks. Both authors got the new test
guidance. Only one got the skill, contracts and live Tenet 2.9.2 reviews.
Times include grading and charge 300 seconds for failures. These scores
include a [faulty Markdown expectation](#checking-the-requests) on both sides.

| First submission | Unaided | Tenet | Tenet slower on shared successes |
| --- | --- | --- | --- |
| Set 19 | 28/30 · 21.3s median · 64.4s p90 | 27/30 · 28.3s · 116.0s | 25/27 |
| Set 20 | 29/30 · 19.5s median · 44.6s p90 | 29/30 · 30.6s · 59.2s | 25/29 |
| Combined | 57/60 · 19.9s median · 51.8s p90 | 56/60 · 28.8s · 84.0s | 50/56 |

Tenet took a median 7.6s longer on the 56 shared successes. Those
authors spent a median 6.9s waiting for review after their own checks.
They put a test in every editing turn. None chose to write a separate
test while review ran.

| Package | Unaided verified and median | Tenet verified and median | Tenet slower |
| --- | --- | --- | --- |
| attrs | 6/6 in 20.9s | 6/6 in 33.1s | 6/6 |
| boltons | 6/6 in 23.6s | 6/6 in 34s | 5/6 |
| click | 6/6 in 21.2s | 6/6 in 27.4s | 6/6 |
| humanize | 6/6 in 21.8s | 6/6 in 26.2s | 3/6 |
| markdown | 5/6 in 27.4s | 4/6 in 38.3s | 4/4 |
| more-itertools | 6/6 in 18.8s | 6/6 in 22.3s | 5/6 |
| packaging | 6/6 in 24.5s | 6/6 in 31.1s | 6/6 |
| rich | 6/6 in 17.8s | 6/6 in 32.8s | 6/6 |
| sqlparse | 5/6 in 19.2s | 5/6 in 28s | 4/5 |
| tomlkit | 5/6 in 17.9s | 5/6 in 24.2s | 5/5 |

**After a pass.** Tenet verified 54 changes by run one, 55 by two and
56 by three. No first attempt reached four. The first working change
cleared immediately in 54 of 56 cases.

| Assisted work | [2.9.1](#sol-high-on-package-changes) | 2.9.2 |
| --- | ---: | ---: |
| Reviews on first attempts | 87 | 64 |
| Submitted the turn after a correct pass | 33/57 | 52/56 |
| Edited again after that pass | 18 | 1 |
| Total turn time after those passes | 1,391.5s | 149.0s |
| Requests to open rules across all stages | 120 | 0 |
| Mean skill and rule characters per call | 1,436 | 661 |

On the 55 tasks both authors verified in both runs, next-turn submissions
rose from 32 to 51. The first requests, revisions, budgets, contracts
and author model matched. Concurrency, test guidance and some checks
differed. The unaided author also took less time.

Three of the four authors who kept working after a correct pass fixed
their tests. One expected a different SQL token. Two Markdown probes
failed to start. All three failed on the upstream fixes too.

On Click, Tenet caught a default arriving as the string `"03"` instead
of the integer `3`. After that fix passed, the author found a prompt
converting its default twice. The unaided submission handled both. On
Rich the reviewer mistook swapped row markers for the desired behavior.
A reply settled it.

**Where the authors got stuck.** On `tomlkit-ordered-mirrors`, both
authors spent 17 of 18 turns looking things up and made a working edit
too late to submit. Only unaided finished `markdown-lesson-outline`.
The Tenet author also had working code on the final turn. Neither
Tenet attempt reached review.

Of 64 reviews on first attempts, five passed code the grader rejected.
Two missed a comma inside a SQL identifier list. Three disagreed with
the faulty Markdown check. Neither author recovered on correction. The
same checks failed after three and six more passes respectively.

**Next request.** Both authors completed 21 of 22 pairs. Unaided took
a median 39.9s, Tenet 56.1s. Five unaided and six assisted submissions
already met the next request. Tenet took longer on 19 of 21 shared
successes. Tenet missed the sign placement error that cost both authors
one pair. All stages cost $9.46 unaided and $11.81 with Tenet.

On `boltons-route-stops`, cancelling batches worked in both submissions.
With `IndexedSet(["dock", "yard"])`, subtracting `complement({"dock"})`
raised `NotImplementedError` in the unaided submission and the first
assisted draft. Tenet caught it. The repair kept `"dock"`, as before.
In a fresh pair with the stronger check, only Tenet verified both
requests. The author handled subtraction before seeing a review.

### Checking the requests

First we clarified three requests, kept every assertion and ran fresh sessions.
Both authors passed the SQL task after we named the caller that scans
`Statement.tokens` directly. Both passed the Humanize follow-up after
we distinguished a separate sign column from replacing a plus in place.

The Markdown example ends `*a**b***c**d***e**f*` with two italic words.
[Python-Markdown](https://github.com/Python-Markdown/markdown/commit/a198bb39b2cfd0c6a976bc5498a31224fe3f05a0)
does that. The [CommonMark reference parser](https://github.com/commonmark/commonmark.js/tree/0.31.2)
leaves `*f*` literal. We spelled out the project's matching rule. Both
authors still failed. Review also asked twice to reverse the nesting of
`****x***`. The author showed that the original code agreed with the edit.

The hidden check for `***a**b*cd*e**f*g*h***` copied the accepted patch’s
output, which loses the letter `g`. Both original submissions kept it.
We replaced that assertion with `***red**ink**blue***sea*`. The project
and reference parser agree on the nesting and keep every letter. Both the
original code and a version that counts only the remaining stars fail.
We also checked that `****urgent***` keeps its original nesting.

Both original submissions passed the revised test. It caught the loss
of the final letter in `sea` in two earlier drafts that Tenet had passed,
and in the unaided submission on the clarification run. These replays
leave the historical scores unchanged.

In a fresh pair with the corrected check, unaided finished in 208s.
Tenet passed a patch that dropped the last letter of `sea`. The third
review during correction cleared a working edit. The author then tested
other delimiter combinations and kept editing. The fifth review ran out
of time. That run exited 2 and counts as a loss.

### Starting with the same diff

On six partial Python changes (`--set history --partial`), unaided
verified all six in a median 27.2s. Tenet verified five in 40.8s,
all on the first review. Both authors passed the independent checks
on all six. Unaided finished five follow-up pairs and Tenet three.
The runs cost $1.43 and $0.82 respectively.

The first `precisedelta-carry` repair passed. The next four edits each
changed an observable result. In minutes, 89.9 seconds became 1.50
instead of 1.48. Later edits fixed half a month, decimal places on a
rounded second and a format with a literal prefix. Unaided handled all
four. The fifth review timed out, so the runner exited 2 and the Tenet
author lost both follow-ups. Keep that failure in the score.

In the JavaScript workflows `offboard` and `retry-budget`, both authors
finished both requests and both follow-ups. Through the follow-up, the
median was 40.4s unaided and 57.0s with Tenet. On `offboard` both authors
removed a cache. Tenet caught a stale reference in the README.

### Pilot comparisons

**Twelve difficult tasks.** We picked known slow changes and missed repairs
before testing. These are development runs. The counts include timeouts
and unfinished turns. Each author started from the parent revision.

| Pilot | Unaided verified | Tenet verified | Contract reads / repeats |
| --- | --- | --- | --- |
| 2.9.1 | 9/12 in 36.8s | 10/12 in 66.0s | 3 / 0 |
| Revised skill | 9/12 in 50.4s | 9/12 in 69.0s | 10 / 2 |
| Same skill, rule titles | 10/12 in 32.9s | 10/12 in 52.2s | 100 / 70 |
| 2.9.2 with both authors using the new test guidance | 10/12 in 32.2s | 9/12 in 48.4s | 0 / 0 |

Times are medians, charging failures 300s. Reads include corrections and
follow-ups. In the last pilot all nine successful Tenet authors submitted
on the next turn after a correct pass. Seven took longer than unaided.
The TOML author used up its turns searching and reading before any edit.
Neither author passed the SQL and Markdown checks, even on correction.

**List rules once.** Looking up four paths returned the same ten rules
in 821 characters, down from 15,024. The reviewer reads the full text.

    tenet rules workspaces/cli/src/{cli,question}.ts workspaces/evals/src/turn.ts workspaces/web/site/start.html

On four pilot tasks, adding the first paragraph stopped the reads but
exceeded the starter fixture’s size budget. Saying when to open a rule
led to 20 reads. Delegating review to Tenet took 11. Explicitly skipping
an up-front read took zero. All four passed, three slower than unaided.

We tried two changes on saved diffs, reversing the order on a second run.

- **Review wording.** Across 35 diffs, both prompts flagged 14 of 20
  failing drafts over the two runs. The shorter prompt needed 403 model calls
  versus 377 and was slower on 41 of 70 reviews. We kept the 2.9.1 prompt.
- **Writing a test.** On the 34 diffs that passed the public example, we
  asked Sol High to start with the smallest input that shows the reported
  problem. Of 68 tests, 52 failed on the original and passed on the
  upstream fix, up from 42. On the nine faulty drafts, 12 of 18 tests
  caught the fault and passed upstream, up from 11. A test failing upstream
  still deserves a look. An accepted patch can miss a case.

**Replay extra findings.** In separate pilots, review helped preserve
prereleases when combining `>=1.0.0` and `>=1.0` in Packaging, keep
optional arguments in a Boltons wrapper and pass the factory result to
an attrs hook. The Boltons repair lost a later positional argument.
Three reviews passed it. The skill now asks the author to check both
cases. Neither author preserved those three behaviors in the 60-task run.

**Stop when access is denied.** One pilot received 105 HTTP 403 responses.
We excluded it and reran with working access. On a single contract the
same denial took two calls in 2.9.1 and one in 2.9.2. Both exited 2.

## Sol High on package changes

We ran sets 19 and 20 once with the 2.9.1 candidate. Both sides used Sol
High, starting from the parent revision. We alternated the first author
and ran up to seven pairs at once. Other checks shared the machine. The
budgets and scoring are [above](../README.md#scoring). Each package supplied one rule
from its history. Generic starters would measure a different workflow.

| First submission | Unaided | Tenet | Tenet slower when both verified |
| --- | --- | --- | --- |
| Set 19 | 28/30 · 33.5s median · 123.0s p90 | 28/30 · 52.0s · 147.5s | 21/27 |
| Set 20 | 29/30 · 25.9s median · 68.6s p90 | 29/30 · 46.9s · 161.1s | 24/29 |
| Combined | 57/60 · 31.9s median · 108.4s p90 | 57/60 · 49.6s · 161.1s | 45/56 |

The median difference on shared successes was 8.8s longer with Tenet.
The median wait for review was 6.1s across 59 starts that reached review.
Tenet finished 38/60 by run one, 53 by two and 55 by three. It cleared
56 of 57 first working changes immediately. Authors still ran 25 more
reviews after a working edit, often after a probe failed.

| Package | Unaided verified and median | Tenet verified and median | Tenet slower |
| --- | --- | --- | --- |
| attrs | 6/6 in 34s | 6/6 in 49s | 5/6 |
| boltons | 6/6 in 47s | 6/6 in 92s | 4/6 |
| click | 6/6 in 43s | 6/6 in 48s | 3/6 |
| humanize | 6/6 in 38s | 6/6 in 45s | 5/6 |
| more-itertools | 6/6 in 11s | 6/6 in 18s | 6/6 |
| markdown | 4/6 in 31s | 5/6 in 62s | 3/4 |
| packaging | 6/6 in 34s | 6/6 in 44s | 5/6 |
| rich | 6/6 in 34s | 6/6 in 57s | 6/6 |
| sqlparse | 5/6 in 19s | 5/6 in 86s | 4/5 |
| tomlkit | 6/6 in 20s | 5/6 in 44s | 4/5 |

**What escaped.** Both authors failed `sqlparse-zone-boundaries`
and `markdown-joined-styles`. We later [replaced one Markdown assertion](#checking-the-requests).
Both submissions also fail the revised test. These tasks accounted for
all three recorded false passes in 87 first-session reviews and eight more on correction.
No correction recovered a submission. On `markdown-lesson-outline`
the unaided author ran out of turns with working code. The Tenet author
did the same on `tomlkit-inline-monitor`, losing its follow-up too.
Unaided finished 20/20 pairs in a median 57.8s, Tenet 19/20 in 99.6s.
All stages cost $12.01 unaided and $18.46 with Tenet.

**Why four or more runs?** All four reviews passed on
`sqlparse-missing-alias-source`. The author kept testing and editing.
In `boltons-job-adapter` the second review caught an invalid call that
the first had cleared. We added a test for a trailing optional keyword-only
argument after scoring. Replaying it rejected the first two of five
patches and passed the last three, the upstream fix and the unaided
submission. Count one more false pass under the stronger check.
The six reviews on the Markdown correction all missed the same failing
case. A fresh pass never replaces a failing test.

**What the author received.** Both batches used a 537-character review
instruction. Authors could open rules alongside source. That made it
possible to read an entire rule again on each turn until it left the
twelve open excerpts.

We tested the final wording separately on four known requests from the
[pilot](#sol-high-pilot). Use `rich-unbounded-throughput`,
`boltons-streamed-query-params`, `sqlparse-compact-subqueries` and
`click-bare-decorators` in that order with `--at-once 4`. The new wording
says when to consult examples. Opening one expands it for a single turn.

| Four requests and five follow-ups | First trial | Revised |
| --- | ---: | ---: |
| Assisted calls | 78 | 71 |
| Contract reads requested | 79 | 11 |
| Mean skill and contract characters per call | 5,365 | 1,014 |
| Largest such payload | 7,935 | 3,765 |
| Verified first submissions with Tenet | 3/4 | 4/4 |
| Completed pairs with Tenet | 3/5 | 5/5 |

The unaided author finished all requests both times. Rich went from
17 contract reads to two on the first request. Its first trial ran out of
turns with working code. The second took four reviews, including a catch
on the error raised for a non-iterable. Tenet was slower on all four
repeated requests. These trials show a reduction in repeated text. They
cannot tell us how much time the change saves.

**In-progress diffs.** With the revised editor, both authors received the
same six [partial repairs](../README.md#rules-from-repository-history). Tenet verified
5/6 in one or two reviews. Unaided verified 4/6. Tenet was slower on
three of the four shared successes. The median difference was 12.6s.
Tenet completed all three follow-ups, unaided two. The difference came
from Humanize. The unaided model hit the deadline during a call and the
runner exited 2. Keep the timeout in the score. On Click both authors
reached the turn limit with working code. All four Tenet reviews passed,
but the author kept editing after failed probes.

**Review controls.** A deletion left an invalid import and call at lines 1
and 10,000 in a 959,890-character file. The reviewer saw both references in
a 7,644-character question, flagged the import and cleared its repair.
The photo case caught the leftover and cleared the clean change. In
`separate-grace-clock`, all three broken variants surfaced the duplicate
calculation under a different contract. Regrading the same reports gave
3/3 delivered, 0/3 for the expected rule. The clean variant passed and
all eight grader controls matched their labels.

## Sol High pilot

Can a strong author save time by handing contract review to Tenet? We
reused two requests per package from sets 17 and 18. Thirteen had a
follow-up. These known cases help us improve the experiment. Use fresh
tasks to estimate how much time Tenet saves.

Build the [pytest image](../README.md#incidents) first. To repeat the comparison,
use the same [package runner](../README.md#package-sessions) and a new output file.

    set -- attrs-named-snapshots attrs-optional-thresholds \
      boltons-streamed-query-params boltons-archive-offsets \
      click-bare-decorators click-exact-prompt-suffix \
      humanize-clock-skew humanize-estimated-bytes \
      itertools-order-by-margin itertools-empty-allowlist \
      markdown-local-glossary markdown-longer-code-fences \
      packaging-incomplete-group packaging-identifier-endings \
      rich-unbounded-throughput rich-log-identifiers \
      sqlparse-compact-subqueries sqlparse-update-targets \
      tomlkit-zero-exponents tomlkit-replace-route
    bun "$incidents" --certify "$@"
    bun "$sessions" --tenet bin/tenet --repeat 2 --at-once 10 --save "$runs/sol.json" "$@"

Both authors used GPT-6.2 Sol High. Each request allowed 18 turns,
300 seconds and $1 including review. Only one author had the contracts,
[skill](../../../skills/tenet/SKILL.md) and live Tenet 2.9.0. We reversed
the order on the second trial. The CLI and its review models stayed fixed.
Up to ten pairs ran at once on a shared machine. The Click rerun overlapped
the second comparison. Test and model latency varied between trials.

Each original revision failed the hidden check. Each upstream fix passed
it and the selected tests from the original revision. We added two checks
that exposed gaps in earlier submissions. Sorting by calculated values
must work with an iterator of column numbers. URL parameters must work
when the module is used by itself. Reading old tuple snapshots is a
separate follow-up because the upstream attrs fix didn't support it.

**One parent test contradicted the Click follow-up.** It expected
`other_cmd` to become `other-cmd` after we asked to strip `_cmd`. We
kept all 20 first requests. Neither author completed the conflicting
pair in any trial, so the number of successes is the same for all 13
pairs and the 12 with compatible tests. Each of those 12 has at least one
working patch. For Click we switched from `test_commands.py` to the six tests in
`test_custom_classes.py`. They exercise decorator calls and registration.
They pass on the parent, the reference fix and a saved suffix repair.
With the corrected selection, both authors completed both requests
twice. The two runs took 135s and 126s unaided, 206s and 156s with
Tenet. These reruns cost $0.54 and $0.72 respectively. We kept them
separate from the original comparison.

**The editor lost the author's place.** In the first trial, all ten
unfinished first requests reached turn 18 before attempting an edit.
Seven patches passed the checks but had no turn left to submit. Opening
four excerpts could evict every line the author had just read. We
repeated both trials with room for twelve excerpts. We also told both
authors which tests run and to edit once they know how to check the
change. This measures the two changes together.

Times include verification. An unfinished request costs 300 seconds.
“Slower” counts only first requests both authors finished. Spend includes
all follow-ups. Paired numbers list unaided first, then Tenet.

| Excerpts | Trial | Verified out of 20 | Median | p90 | Slower | Completed pairs | Spend |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4 | 1 | 17 / 13 | 42.8s / 63.3s | 300s / 300s | 10 of 13 | 9 / 7 | $4.01 / $7.36 |
| 4 | 2 | 17 / 13 | 98.4s / 90.4s | 300s / 300s | 4 of 12 | 10 / 8 | $4.13 / $6.64 |
| 12 | 1 | 20 / 20 | 43.0s / 53.4s | 94.6s / 106.5s | 14 of 20 | 12 / 12 | $3.11 / $5.62 |
| 12 | 2 | 20 / 20 | 26.2s / 39.7s | 75.8s / 131.0s | 19 of 20 | 12 / 12 | $2.89 / $5.72 |

**Authors finished reliably with twelve excerpts. Tenet still took
longer.** Each package had four comparisons. Tenet was slower on all
four for Humanize, Packaging and TOML Kit and three of four in each
other package. Before final grading the median submission times were
34.5s / 41.3s and 22.1s / 36.1s. Through the 12 compatible follow-ups
the medians were 67.1s / 88.7s and 47.0s / 68.9s. Tenet took longer
on 11 of 12 in each trial.

The Tenet author started review with the first edit on all 40 first
requests. They submitted after one review on 17 and 18 tasks respectively,
and after two on the rest. In each trial 18 of 20 first working patches
cleared immediately. No first request received a false pass. Including
follow-ups, 71 reviews made 815 model calls. The two passes that disagreed
with the checks both involved the conflicting Click test. Both authors
flagged the conflict for the owner. Neither submitted a failing patch.

The median wait beyond testing was 7.2s and 6.9s on first requests.
Subtracting that wait still leaves 14 of 20 slower in each trial. The
Tenet author used 20 extra turns across the 40 comparisons. Look at what
made those turns necessary before changing the review models.

## Does the agent finish sooner with Tenet?

Earlier Haiku comparison, December 29. We ran the released 2.9.0 CLI with a shorter skill.
The CLI, models and reviewer prompts stayed fixed. Only the Tenet
author received the six starter contracts and a rule we wrote for the
experiment asking reviewers to check behavior the public example skipped.
After scoring we clarified one instruction in the skill. A filtered
pass still needs a full `tenet` run before landing. All measured sessions
used the full diff.

Each [package session](../README.md#package-sessions) started from the parent of
a real upstream fix. Both authors used Claude Haiku 5.5 with the same
editor, public example, 18 turns, 300 seconds and $1 per request.
Each wrote their own patch. We alternated who went first and ran up to
12 tasks at once per batch. Runs shared the machine and model service.
We kept all first attempts, including failed calls and escalations.

We checked each symptom against the original and fixed revisions before
running either batch. The 25 follow-ups come from later upstream changes.
The second author inherited the submitted files and the same set of tools.
Independent checks covered both requests. Each pair started from the
first submission, even when several requests followed the same change.

**Tenet took longer in both batches.** Times are the median and 90th
percentile through the first verified submission. Failures cost the full
time window. Spend includes follow-ups. One submission on each side
already met its next request.

| Set | Unaided | Median / p90 | Both requests | Tenet | Median / p90 | Both requests | Spend, unaided / Tenet |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | 27/30 | 39.1s / 74.7s | 9/12 | 27/30 | 58.3s / 234.5s | 11/12 | $0.23 / $1.95 |
| 18 | 29/30 | 28.8s / 56.1s | 11/13 | 28/30 | 42.5s / 139.9s | 11/13 | $0.32 / $1.23 |
| Total | 56/60 | 32.0s / 72.1s | 20/25 | 55/60 | 51.4s / 214.9s | 22/25 | $0.55 / $3.18 |

Both authors finished 52 first requests. Tenet took longer on 41, with
a median difference of 15.0 seconds (47.6% longer). The table shows the
six requests per repository and compares time only where both finished.

| Package | Unaided | Tenet | Tenet slower | Median difference |
| --- | --- | --- | --- | --- |
| attrs | 6 | 5 | 5/5 | +23.0s |
| Boltons | 5 | 6 | 5/5 | +99.4s |
| Click | 6 | 6 | 5/6 | +14.1s |
| Humanize | 6 | 6 | 4/6 | +11.4s |
| more-itertools | 6 | 6 | 4/6 | +19.2s |
| Markdown | 6 | 6 | 3/6 | +4.4s |
| Packaging | 6 | 4 | 3/4 | +2.1s |
| Rich | 5 | 6 | 4/5 | +14.9s |
| sqlparse | 6 | 6 | 5/6 | +11.5s |
| TOMLKit | 4 | 4 | 3/3 | +23.0s |

**Where the time went.** Across those 52 requests the Tenet author took
310 turns against 256 unaided. Waiting for review after tests accounted
for 438 of the 1,169 extra seconds. On 40 shared successes with one
review the median delay was 8.7 seconds. On the other 12 it was 46.9.
In the only five-review session, the Boltons author misunderstood a
byte offset and kept editing after a correct first pass.

On those 52 tasks, cut-off answers and other rejected turns cost 536
seconds with Tenet and 153 unaided. In 16 Tenet sessions the author
did more work after a correct pass before submitting. Those extra turns
took 377 seconds, including waits and rejected actions already counted
above. Some checked behavior the grader missed.

**Convergence.** Tenet authors verified 41, 48 and 54 of 60 submissions
by runs one, two and three. Three never reached review. In three sessions
the author fixed a patch that failed the independent checks. All three
repairs cleared as soon as they worked.
Across both requests, 115 reviews made 1,285 model calls. Every review
finished and none cleared code that failed the saved checks. Three
sessions ended on an invalid action or a cut-off answer. Both batches
returned status 2. All 60 results count.

**Where the outcomes differed.**

- Only Tenet finished the TOMLKit route replacement, Boltons table and
  Rich terminal cases. Tenet showed how saving a replaced table moved a
  neighboring key under it. The other two patches already passed the
  checks at first review.
- Only the unaided author finished the attrs keyword, TOMLKit schedule
  and two Packaging cases. The first two Tenet authors ran out of turns
  before review. A working Mac wheel fix stalled over whether to share a
  version check. The author kept requesting review without changing code
  or supplying new evidence. The other Packaging author escalated a real
  conflict in our request.
- Neither finished the inline TOMLKit change. Including unfinished
  attempts, each side ended with 57 first patches that passed the checks.

**Fixture correction.** We originally asked Packaging to “Exclude only
matching members, including arbitrary strings admitted by full() and
literal pins.” Both authors and upstream drop unrelated unpinned strings
when subtracting a singleton narrows the bounds. We kept the scores,
clarified the [request](../incidents/packaging-bundle.yaml) and verified
a new check for that case against both pinned revisions.

**Second requests.** Through both changes, median time was 71.2 seconds
unaided and 121.3 with Tenet. The 90th percentiles were 338.0 and 327.7
seconds. The two additional completions came from Boltons, where the
unaided first patch failed, and attrs, where the unaided author escalated
before editing. The Tenet reviewer also caught a missing wildcard export
that the attrs checks missed.

### Development cases

We ran the first task per package from set 15 and all 12 deliberately
incomplete patches from `tune` with the published skill. We then repeated
both sets with the shorter skill. It asks agents to let Tenet check rules
while they test caller behavior and to stop when both agree. Both sides
started fresh each time. The unaided results moved too, so these samples
cannot isolate the effect of the wording.

| Starting point | Unaided | Median / p90 | Both requests | Tenet | Median / p90 | Both requests | Spend, unaided / Tenet |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Set 15, published | 3/10 | 300s / 300s | 2/8 | 3/10 | 300s / 300s | 3/8 | $0.22 / $0.69 |
| Set 15, shorter | 5/10 | 252.7s / 300s | 3/8 | 3/10 | 300s / 300s | 2/8 | $0.26 / $0.75 |
| Incomplete, published | 6/12 | 168.5s / 300s | 6/16 | 9/12 | 65.9s / 300s | 11/16 | $0.14 / $0.93 |
| Incomplete, shorter | 7/12 | 93.7s / 300s | 7/16 | 7/12 | 117.3s / 300s | 11/16 | $0.21 / $0.95 |
| Upstream fixes, shorter | 12/12 | 13.7s / 25.6s | 13/16 | 11/12 | 67.7s / 149.1s | 13/16 | $0.13 / $1.79 |
| JavaScript, shorter | 15/16 | 13.9s / 23.9s | 15/16 | 15/16 | 22.0s / 83.3s | 15/16 | $0.07 / $0.53 |

All five false approvals across the two pilots missed Boltons cursor
or decoding errors. Rich fell from seven reviews to two and still lost
both times. The author thought the one-edit limit after a cutoff ruled
out a fix in stages. Markdown took four reviews on the first request
and five on a later request in the repeat.

On incomplete patches Tenet was slower on all five common successes
in each run. The published skill had three false approvals on initial
patches, the shorter one four. Both missed SQL block splitting. The
shorter run also had two interrupted reviews. The dependency resolver
passed review while accepting a cycle. A separate Markdown author found
that quoted footnote text disappeared despite a passing review and
checks. That escalation still counts as unfinished.

We also supplied the 12 accepted upstream fixes for those same
requests. Tenet took longer on 10 of 11 common successes. The
[sqlparse loop](../../../.context/research/interruptions.md#can-both-findings-be-right)
timed out on review 11. The author kept undoing two independent changes
together. Both failures reproduced. Two reviews were incomplete across
the set. On later requests a Markdown review missed a custom label and
an extrema change took four reviews to cover both functions and their
type declarations.

On the 16 original JavaScript workflows, Tenet missed an opt-out
between retries. Its author handled a duplicate provider event before
review where the unaided author missed it. Both finished the same 14
other workflows. Tenet took longer on all 14 through the second request.
Across all 16 the median for both requests was 54.9 seconds with Tenet
and 26.0 unaided.
