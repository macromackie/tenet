# When should an agent start review?

**Start on a ready diff and run the remaining checks alongside it.**
The proposed instructions took 389 author turns across 60 starts,
up from 318 with the 2.9.2 opening. First-turn reviews fell from 15
to seven. Neither group wrote a test during review.

## Public changes

Each of 30 cases contributes a faulty PR revision and its actual upstream
correction against the same parent. Some corrections are on branches.
The Click plugin case spans two PRs. Each batch has 15 cases across ten
projects. The 60 starts represent 30 changes.

We rotated all six orders across starts. Each author used Sol High and
the same package tools. Unaided got no contracts or review. Both assisted
authors had the same project rule and compiled CLI. We varied the part of
the skill before the first subheading. The comparison uses the v2.9.2
opening and a candidate that says to test the caller while locating the
code, then write any missing test during review. The tool description
explained how to request review without prescribing when.

A first submission needed passing behavior checks and, when assisted,
live clearance on that tree. We counted each failure as 300 seconds. p90
uses nearest rank. Costs are recorded author and review charges.

| Batch | Opening | Verified | Median | p90 | Wait on corrections | Cost |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | Unaided | 29/30 | 16.8 s | 54.7 s | — | $4.31 |
| A | v2.9.2 | 28/30 | 20.6 s | 143.3 s | 3.9 s | $5.69 |
| A | Candidate | 27/30 | 21.5 s | 138.5 s | 3.7 s | $6.85 |
| B | Unaided | 29/30 | 23.4 s | 82.9 s | — | $4.43 |
| B | v2.9.2 | 30/30 | 29.5 s | 86.0 s | 8.0 s | $3.81 |
| B | Candidate | 30/30 | 28.8 s | 141.2 s | 5.8 s | $5.92 |

The candidate took longer than v2.9.2 on 35/57 shared successes,
by a median 0.9 s across all 57 pairs (+6.1%). Against unaided it
took longer on 45/55 by a median 4.6 s (+33.8%). The median wait on
working changes was 5.2 s versus 4.5 s with v2.9.2. The goal was under
two seconds. In B, the four slowest candidate sessions used 15–18
turns. Three first edited on turn 14 or later.

A provider limit interrupted B after 34 of 90 runs. We kept those
results and filled the other 56 slots. Excluding all six starts split
by the interruption, the candidate still took longer than v2.9.2 on
31/51 shared successes, by a median 0.9 s. Omitting any one repository
also left the median paired difference positive.

### What happened on the difficult changes?

All final trees passed the frozen behavior checks. Some authors reached
a limit before they could submit or get clearance. Both assisted groups
cleared 28/30 first working repairs.

- **Click plugin spellings.** Both assisted authors restored the only
  covered file to the parent version. The runner mistook a coverage gap
  for an interruption. It invoked the CLI 13 and 15 times on unchanged
  trees, with zero reviewer calls. Replaying the candidate's tree after
  the runner fix stopped at one invocation and left the change unverified.
- **TOMLKit config stream.** Saving `x = {a.b = 1, a.c = 2}` turned
  two settings into `a.b = 1c = 2` on the draft and upstream correction.
  The reviewer caught it with v2.9.2 on the draft and with the candidate
  on the correction. On the draft the candidate reviewer also caught a
  lost space before a date comment. Both assisted authors preserved
  both inputs on the draft. The candidate also fixed the correction.
  All three sessions ran out of time or budget. Both unaided submissions still
  corrupted the dotted keys.
- **TOMLKit editor signature.** With v2.9.2 the reviewer found a crash
  on a blank line after the byte order mark. The author's concurrent
  test found a different failure when adding a setting. All three
  submissions handled that blank line. Both TOMLKit cases now have
  follow-ups for the extra defects.
- **Markdown form examples and Click configured help.** Unaided used
  the last turn editing each draft. Both assisted authors submitted.
  In the Markdown case v2.9.2 passed faulty code. Across both batches
  there were six such approvals on five drafts, including Packaging,
  attrs, Rich and TOMLKit. The authors' own tests caught all six.
- **Click optional pairs.** The candidate author tested an offset
  converter and found an explicit default was converted twice despite
  a green review. Neither comparison submission fixed it. We added
  that input after scoring.
- **attrs validation.** With v2.9.2 the author kept testing edge cases
  in how validators construct errors. All four distinct trees passed.
  This was the only other session to reach a fourth review.

## Later requests

Eleven separate requests started from upstream corrections, including
a failed PDF export and two edits to a split TOML table. These test new
work on a common base. They don't measure maintenance of the authors'
own submissions.

| Opening | Verified | Median | p90 | Cost |
| --- | ---: | ---: | ---: | ---: |
| Unaided | 11/11 | 31.9 s | 94.5 s | $1.93 |
| v2.9.2 | 11/11 | 23.7 s | 60.4 s | $1.59 |
| Candidate | 10/11 | 25.8 s | 48.1 s | $1.44 |

The candidate lost 99 seconds on three rejected edits in TOMLKit.
The last edit passed the checks but left no turn for review or submission.
On a new input with three sections of one region and two neighbors, both
assisted solutions failed the first split-table follow-up. Only v2.9.2
failed the second. Unaided passed both. The expanded checks now exercise
that input. The table retains the original scores.

## Did other wording help?

On 14 earlier corrections, six drafts and 11 follow-ups, shortening the
opening moved first-turn launches from 11 to 16. Both openings verified
30/31. The shorter one finished in 24.3 s versus 27.1 s at the median.
On the working changes alone it took 18.9 s versus 16.8 s, and median
waiting was still 5.4 s. Neither author wrote a test during review.
Both broke Humanize's rounding at 3,598 seconds while adding millisecond
precision. The earlier assertion caught that regression after green
reviews. These runs preloaded the source on both sides. We discarded
a pilot that charged only one side for that download.

On 20 different corrections and six drafts, we asked authors to start
review in the background before writing a new test. Both arms also
got clearer tool instructions. Only one author per arm did it, both
on the same Markdown case. The new wording verified 26/26 in a median
30.8 s, versus 25/26 in 28.9 s with v2.9.2. It took 149 turns versus
108. Median wait on working starts fell from 5.5 to 4.7 s.

Three reviews with the new wording led to useful fixes. Taking the
first bucket key consumed every row, empty quoted TOML table names
failed and multiline literals changed value. With v2.9.2 an author
broke a working iterator by reading its values in reverse instead of
returning the last key. Both the submission and attempted correction
passed review and failed the caller check.

### Which opening did we keep?

We went back to the opening from v2.9.2. We compared it with the
branch's earlier instruction to try a caller test while locating the
code. Both used the final runner on the same 14 corrections and six
drafts as the short wording trial, in reverse order. Both verified
20/20 and cleared all six first working repairs. The branch wording
took 79 turns versus 71, a median 21.0 s versus 20.5 s. It was slower
on 13/20, by a median 1.7 s across all pairs. On working changes
median wait was 6.0 s versus 5.8 s.

The frozen checks missed a difference. At width six, Rich lost the
digit `6` in `ID １234567`. Both reviews passed that tree. Only the
v2.9.2 author found and fixed the loss. In SQLParse both reviews
caught missing quote escaping on grouped SQL. Both authors fixed the
Python and PHP output. The [replay](#what-reached-the-author) covers
these two defects. These were familiar tasks. The result doesn't
establish a general speed advantage.

## How much time could an earlier start save?

On 14 upstream corrections we timed two jobs together. Sol High wrote
and ran one caller test. Tenet reviewed the same frozen change. We
alternated which schedule ran first. Starting review while Sol wrote
the test took a median 10.75 s. Starting it when the test ran took
15.14 s. The tests and reviewer answers varied between runs.

Both tests and both reviews passed on nine pairs. The earlier start
finished sooner on eight, by a median 3.6 s across the nine. On the
exception, TOMLKit, the same review took 41 s instead of 16 s. Both
reviewers cleared the change without looking up any more code.

On the other five pairs one test request failed before running and
five tests failed. Both Markdown tests assumed
`[a] [b]` was two links. Using `[a][] [b][]` confirmed both definitions
survived. Rich tests imposed extra formatting requirements. The SQL
test exposed a real quote escaping bug. All 28 reviews completed,
including five with findings.

This measures time until both jobs finish. Only a full session shows
whether the author chose that schedule and finished the change sooner.

## Combined changes

Three new cases combine failures across routes, storage and workers.
We checked behavior through their callers, including a forced conflict,
two active pickup codes, delivery failures and a JSON round trip.

| Change | Main issue reported | Second issue reported | Full repair passed on run two |
| --- | ---: | ---: | ---: |
| [Kit checkout](../cases/kit-checkout.yaml) | 3/3 stale codes | 2/3 separate commits | 3/3 |
| [Transfer receipts](../cases/transfer-receipts.yaml) | 3/3 wrong audit ID | 3/3 swallowed errors | 3/3 |
| [Closure recovery](../cases/restore-reservations.yaml) | 3/3 lost bookings | — | 3/3 |

These are live reviews of scripted repairs. The median across both
invocations was 23.3 s. The second invocation took a median 7.9 s.
Earlier fixtures duplicated the eligibility decision. One kit fix
remained open and a closure fix drew a similar objection. Sharing
eligibility kept the exercise focused on the intended faults.

The [longer sequence](../README.md#stability) also tries an unchanged
tree, an unrelated edit, a partial fix, restoration and a new regression.
On the current fixtures, reviewers named eight of nine fresh primary
faults. All three restorations were caught. Closure had four unfinished
reviews, including the repair. An earlier complaint about the write path
remained unsettled. A two-run success doesn't establish convergence after
repeated edits.

## What reached the author?

On [five known catches](../README.md#replay-a-previous-catch) we checked
the original faulty and repaired tree IDs and reproduced each failure
before review. Three live repeats caught 7/15. One confirmation using
the tracked runner caught 1/5. By problem, SQL escaping scored 4/4,
iterator over-read 2/4, Rich text loss 1/4, TOML header spacing 1/4 and
split tables 0/4. Eleven faulty trees passed. One raised a separate
formatting issue that also affected its repair. Every named catch
cleared on the next review. No author or skill participated.

On eight older PRs we linked the public request from each package rule.
Each draft and correction ran twice, reversing order. The link removed
four lookups, yet only 12/32 pairs sped up. Median paired review time
increased 1.95 s. Reports named 5/16 draft faults instead of 1/16 but
missed nearby defects. Keep links selective.

An invoice-import example clarified rollback for the kit reviewer.
It identified the issue 3/3 instead of 2/3. Other rules already surfaced
the issue. Across three repeats with each wording on kit and transfer,
all twelve draft reports named both faults and all twelve fresh repairs
passed. We kept the original wording.

## Reproduce the cases

Use [package sessions](../README.md#review-a-pull-request) with each
group of names, once as given and once with `--accepted`. The usual
runner tests one skill against unaided. Keep both assisted arms on the
same harness for a three-way comparison. The new checks described
above postdate the study.

**A**

`humanize-transfer-labels`, `itertools-latched-sensor`, `markdown-form-examples`,
`tomlkit-config-stream`, `attrs-reusable-fields`, `boltons-short-streams`,
`attrs-independent-caches`, `boltons-cache-checkpoints`, `click-plugin-spellings`,
`packaging-exclusion-only`, `rich-stalled-iteration-speed`, `sqlparse-report-aggregates`,
`click-optional-pairs`, `humanize-timeout-readings`, `itertools-template-boundaries`.

**B**

`attrs-validation-locations`, `boltons-headerless-exports`, `click-configured-help`,
`packaging-recombined-feeds`, `rich-redirected-width`, `sqlparse-editor-coordinates`,
`rich-inline-tree-tail`, `sqlparse-declared-encoding`, `tomlkit-monitor-credentials`,
`humanize-sensor-decimals`, `itertools-packet-fields`, `markdown-heading-callback`,
`tomlkit-editor-signature`, `markdown-inline-step-numbers`, `packaging-local-wheel-ceiling`.
