# Finding the right code

**Test the caller early. Keep search available.** We tried new instructions for
authors and, separately, different ways to point reviewers at relevant code.
The CLI, its models, the contracts used for scoring and the review process stayed
at 2.9.2. The extra evidence experiments ran outside the CLI.

## Why start with the author?

In the [60 previous handoffs](handoff.md), 44 shared successes took longer
with Tenet. Only 16 of those had a reviewer or checker lookup. Subtracting
all visible wait on every review with a lookup still left 43 slower pairs.
That estimate holds every author action fixed. An earlier finding could
change the author's next move.

On first attempts, 14 of 86 reviewer assignments and all eight checker
assignments used tools. With the starter contracts the counts were 11 of
50 and three of three on eight handoffs. Count one lookup per agent here,
even if it requested several files. There is little time to save by
running another model before every small review.

## Real diffs

We compared Sol High alone with the same author given the project rules,
skill and live Tenet. Both could read the same parent tests and docs.
We repeated each pair with the previous instructions and with an invitation
to test the caller while locating the code. The assisted author could run
that test alongside review or write another test if a question remained.
Both authors could rerun a saved test with an edit.

**All 26 pairs verified on the first submission** with the final instructions.
The assisted author took 100 turns, down from 141 with the old guidance.
Turns spent only looking up code fell from 54 to 15. The unaided author
took 108 turns, down from 117. First probe results arrived a median 5.5 s
into the assisted turns, down from 17.3 s. This clock starts at the first
turn and includes earlier review waits.

| Final instructions | Unaided | With Tenet |
| --- | ---: | ---: |
| Median time through verification | 23.2 s | 29.9 s |
| 90th percentile | 91.3 s | 62.2 s |
| First submissions, total cost | $1.91 | $1.99 |
| Verified follow-ups | 3/4 | 3/4 |

Tenet took longer on 15 of 26, by a median 3.1 s across all pairs.
It was faster on eight of twelve faulty drafts. Of the 26 assisted
sessions, 23 took one review and three took two. Both the Boltons pickle
draft and TOMLKit flags draft passed review while the author's concurrent
test failed. Both authors fixed the faults. A pass alone would have
shipped broken code.

On **14 working upstream corrections**, the first revision often left a
turn just to start review. The final wording asks the author to start
review with the first probe if the diff looks ready. All first submissions
verified with both authors. These are totals for the assisted author and
paired timing differences on the same tasks.

| Instructions | Author turns | Just start review | Median to first probe | Median wait | Slower than unaided | Median paired delay |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous | 63 | 0 | 12.8 s | 1.2 s | 8/14 | 3.4 s |
| Test while reading | 46 | 8 | 5.8 s | 4.1 s | 11/14 | 11.9 s |
| Also review a ready diff with that test | 39 | 1 | 6.9 s | 3.6 s | 11/14 | 7.8 s |

Previously the author often spent a turn writing a test during review.
Now an early check can leave the author waiting for a verdict. In the
final comparison, the unaided author used 45 turns. Median submission
time before grading was 9.9 s unaided and 20.4 s assisted. The two
medians through verification were 14.3 and 26.6 s. The 90th percentiles
were 46.7 and 52.8 s. Fewer calls alone didn't close this gap.

Even subtracting **all exposed review wait** from each assisted run
would still leave nine of 14 working changes slower, and twelve of 26
overall. This keeps author decisions, provider latency and grading fixed.
On `attrs-inherited-conversion`, the assisted author took 15 turns to
the unaided author's nine. Waiting for review accounted for only
9.4 seconds of the 92.2-second difference.

On **six new faulty PR drafts** both authors verified six first submissions
under each set of instructions. Tenet was slower on four, one and two
respectively. With the final wording, the first working edit cleared in a
single review on all six. Median verification took 39.7 s unaided and
33.0 s assisted. The difference within each pair had a median of 8.9 s
in Tenet's favor. The agents repaired these drafts before seeing a finding.
We reversed the order of the six cases on the last run, changing which
author went first. Don't extrapolate from these six.

We strengthened two checks after the first comparisons. Removing the
short-label cache in Rich and leaving a stale keyword in the more-itertools
type stub had passed. Both now fail. Regrading both sides on the saved trees
changed no passing scores.

Four [earlier findings](handoff.md) became hidden follow-ups. Replay of
the saved assisted submissions passed all four. The corresponding unaided
submissions and upstream corrections each passed none. These cases were
selected after the fact. A follow-up tests the first submission, then gives
both authors a chance to fix it. It never changes the original grade.

With the final instructions, both first submissions handled the Rich
wrap. Only the assisted author also avoided reading the next item from
a count-limited iterator. Both agents needed a follow-up for the length
of a split TOML table. On restoring the spelling of a TOML header, both
authors made working edits on the eighteenth and final turn. Neither
submitted. The assisted author never got to review. Keep that failure
visible even when counting reviews to clearance.

We saw the same late edit in all six attempts across the three sets
of instructions. Of 40,826 nonblank Python lines requested before the
edits, 66% had appeared in an earlier read. Only 11% of the total
appeared in the twelve excerpts still open when requested. We counted
each line per read, by file and line number, excluding searches.

We replayed the follow-up on two sets of saved first submissions, with
the same budget. Asking for an early edit and reminding the author to
reserve a turn for submission each yielded one finish in four attempts.
In both cases it was the same unaided starting point. We also listed
the open ranges and asked the author to read only for a missing fact.
Both assisted authors still waited until the final turn to edit.
We kept all three reminders out of the standard instructions.

**Replay the earlier nine-review loop.** In two fresh comparisons on
`itertools-final-event-key --accepted`, the revised assisted author
finished in one review on the first try and two on the second.
Unaided Sol missed both first submissions, then recovered one.
With the previous wording the assisted
author verified once in one run and once in six including a correction.
The six included two passes on broken code. Keep repeats of this known
case separate from the 26 pairs.

One slow SQLParse review caught a real error. Run the Python output
filter on grouped SQL containing `SELECT ('oak')`. The upstream correction
emitted invalid Python. Both authors repaired it in all three comparisons,
so this extra check provides no evidence of a comparative gain.

## When the author keeps reading

We reconstructed the excerpts visible on 1,548 Sol High calls across
294 attempts, including repeated cases and follow-ups. No turn consisted
solely of asking for code still open. Only five turns asked exclusively
for previously read lines. All five recovered lines that had left view.

In the 26 pairs above, all 2,105 nonblank lines requested again after
leaving view on assisted first attempts came from one draft,
`attrs-inherited-conversion`. The author saw all 80 lines covered by
its eventual replacements together on turn four, lost some by turn
five and first edited on turn 14. On the TOMLKit header follow-up both
authors had the lines by turn five. Knowing which lines they changed
later doesn't tell us when they understood the fix.

Neither author reopened lines on the 14 working starts. In the eight
pairs where both finished in two turns, Tenet added 48.8 seconds in
total before grading. Waiting for review accounted for 41.9 seconds.
The author's model calls took 1.0 second longer in total.

**Try the fix after reproducing the failure.** We repeated the TOMLKit
header follow-up from identical saved files twice per author. A short
note carried between turns yielded 67 notes in 72 turns and no finished
repairs. Hiding the countdown until the last three turns also gave zero
of four. So did removing the instruction to compare results when no
comparison was available. We restarted an interrupted run after fixing
the path to the review binary.

When the test failed on unchanged code, we instead asked the author to
try a fix with that test if it reproduced the request. All four finished,
on turns 9, 9, 14 and 17. Both assisted runs needed one review. These
are four attempts on one case.

**Check all eight follow-ups.** Each started from the upstream correction.
We verified the original behavior and reproduced the new failure before
giving Sol High the follow-up. We rotated the order of both instructions
and both authors, with 18 turns, 300 seconds and $1 per attempt. A finish
requires submission, all checks and, for the assisted author, live approval.
A working tree can still run out of turns.

| Author | Verified finishes | Working trees | Turns | Read requests |
| --- | ---: | ---: | ---: | ---: |
| Unaided, previous | 5/8 | 8/8 | 76 | 154 |
| Unaided, try the fix | 6/8 | 7/8 | 62 | 106 |
| With Tenet, previous | 6/8 | 7/8 | 67 | 135 |
| With Tenet, try the fix | 8/8 | 8/8 | 59 | 91 |

Both instructions produced 15 working trees out of 16. The new one
got 14 submitted and verified, up from 11. The assisted author used
one review on seven cases and three on Humanize. With the new wording
Tenet took longer on all six shared finishes, by a median 12.3 seconds.
These timings cover follow-up attempts on known failures. They exclude
the time it took to produce the original PRs.

Humanize was sensitive to which edit the author tried. Returning
“59 minutes” for 3,598 seconds broke an earlier promise to round to
“an hour”. In two further comparisons with opposite orders, the new
wording finished once per author and the old wording never did. Keep
the earlier checks. On SQLGlot the new unaided author edited on turn
three and still ran out of turns with working code.

## What should the reviewer see?

We held the assigned diff, tools, model and checker fixed. We added up to
two short, numbered excerpts from the working tree to one reviewer's
question. No expected path, reference patch or hidden check went to a
selector. Timings include selection and any checker. They exclude the
author and coordination.

**Find the missing promise.** Removing loan extensions leaves a reminder
that borrowers can keep a tool longer. On the original and a version
without the link, a handpicked location or excerpt each produced four
correct findings in four tries. The usual review and an unrelated excerpt
each caught two. In a separate three-repeat comparison the usual review
missed all six. Simple search and Jev each caught all six. All three
accepted both valid variants every time. Even the same question can
prompt different searches.

**Test other rules.** We ran the same comparison twice on the first late
fee, deleted bookings, a duplicated date calculation, the monthly loan
limit and partial shipments. Across ten faulty trees including repeats,
the usual review caught the target four times, search seven and Jev eight.
All ten repairs passed each method. Everyone missed the loan limit twice.
The median review took 6.6, 8.7 and 8.5 seconds respectively. Finding a
real issue can add a checker call.

**Check for distraction.** With and without a second fault, the carrier
manifest reported the full hold for a partial shipment. All twelve reviews
caught that error across the usual prompt, a manifest excerpt and an
excerpt from the command handler. Only one of twelve reported the missing
integer check when present. All six clean reviews passed. Count the two
causes separately even when one blocks the change.

## Unchanged documentation

We repeated the comparison on six public PRs. The target defects were
a badly folded label in Rich, a comparison using the same operand twice
in attrs, slicing a dictionary view in more-itertools, mishandling a
path in pypdf, retaining part of a replaced table in TOMLKit and
untranslated sizes in Humanize.

We reviewed each draft and its upstream correction twice per method,
reversing the order. All saw the same request, caller contract, code
diff and tools. Only unchanged README and documentation files were
eligible for excerpts. Search ranked up to 60 passages by overlap with
the diff and request, weighting request words twice. Jev 1.16 scored
that same list in one call. We also tried giving the reviewer the
passage we thought most relevant. The two ranking methods could add
up to two excerpts of 20 lines and 740 characters each.

| Method | Draft defect found | Other issue confirmed on correction | Median review |
| --- | ---: | ---: | ---: |
| Usual review | 9/12 | 7/12 | 13.4 s |
| Word overlap | 9/12 | 8/12 | 13.8 s |
| Jev | 8/12 | 8/12 | 12.4 s |
| Handpicked passage | 9/12 | 8/12 | 15.9 s |

Times include selection and checking across both revisions. One usual
review of pypdf didn't finish and earned no catch. Jev took a median
352 ms to rank the passages. The chosen line was in the search pool
16 times in 24. Neither ranking method sent that exact line. Other
lines could help too. Even supplying the passage directly gave no
overall gain. Keep ranking out of routine review.

**Check objections on corrected code.** Of 32 reviews that raised
issues, 31 had at least one problem we could reproduce against the
request or earlier behavior. One Rich report correctly described lost
text but claimed the parent preserved it. That example failed on both.
We checked each example on the parent, draft and correction.

- In more-itertools a sized iterator over ABCDE yielded AB, E and an
  empty group. The parent yielded AB, CD and E.
- In pypdf an exception inside a writer block replaced a two-page file
  with a one-page file. Usual review caught that twice. Jev flagged a
  closed caller-owned buffer twice and missed the overwrite both times.
- In Rich, folding `ID abcd界 x` at width four dropped the x. Jev caught
  mixed-width text loss twice and usual review missed it twice. In
  four more runs per method, Jev and usual review each flagged it once
  and word overlap twice. Those examples also lost text on the parent.
  Count them as reports of incomplete folding, separate from regressions.

## One decision or several?

In a development set of 28 snapshots, search proposed up to ten ranges
from changed names, routes, callers and nearby definitions. Sixteen lists
contained at least one target line. Others included cases where the reviewer
already had the file. Search put a target in its top two 14 times. Jev 1.16
did so 15 times, Clef 2 eleven. Reversing input order gave 14 and 15.
Each model scored the same candidates together, from unrelated (0) to
evidence that could prove or disprove a breach (3). We kept up to two
scoring at least 1.5. These are retrieval counts, independent of verdicts.

**A wider search helped when the wording changed.** “Renew online” shared
no words with the deleted route. It ranked 24th among 43 passages of prose
in this fixture. A second reminder asked borrowers to move the deadline
in their account. We paired those with a return request and a requirement
to return the tool before booking again. Each row represents three runs
of each of those four variants.

| Method | Faults caught | Valid reminders accepted | Median review |
| --- | ---: | ---: | ---: |
| Usual review | 0/6 | 6/6 | 5.9 s |
| Search for code references | 0/6 | 6/6 | 5.6 s |
| First two passages by word overlap | 0/6 | 6/6 | 6.1 s |
| Jev scoring all passages together | 6/6 | 6/6 | 8.1 s |

Selection itself took a median 288 ms in the last row. In a separate
retrieval test on four faulty reminders in both input orders, Jev picked
the right passage 8/8 times from all passages, 6/8 from the first twenty,
and 0/8 when it picked two files by path and opening lines before reading
their passages. This is one feature. [Test the same idea](../../../.context/research/selection.md)
on unrelated requests before drawing a general conclusion.

**Try real documentation.** We replayed three public PR drafts and their
corrections twice with the usual reviewer, the first two passages and Jev
ranking up to 60 passages. We included unchanged public docs in all three
trees for each comparison. Only Jev showed the Markdown extension reset
instructions both times. The reviewer caught the leaked abbreviation
once. On more-itertools the empty-stream example did nothing to expose a
changed keyword argument. The stream contract doesn't promise keyword
compatibility. On Click the list-of-aliases example never entered the pool.

Both the usual and Jev-assisted reviewer questioned the corrected Click
flag. We ran the Boolean callback on all three revisions. An environment
value of `false` reached it as false on the parent and true on the correction.
The request specified activation for nonempty values on a priority flag.
Whether Boolean flags should follow that convention needs an owner decision.
We give neither method credit for catching the alias bug.

**Keep the checker independent.** We replayed six fixed claims and
rebuttals, three that should stand and three that should fall. The usual
checker, simple excerpts and Jev all got six right. The checker made
8, 12 and 13 lookups respectively.

## Large changes

We replayed four complete Tenet diffs twice per method, reversing order.
Each started with empty review history. The guide pointed to changed line
ranges. The excerpt methods showed clean post-edit code from those ranges.
The timed Jev variant used the local preparation window and skipped late
results. All assignments retained their full marked changes and tools.

| Revision | Usual review | Line guide | Local excerpts | Timed Jev |
| --- | ---: | ---: | ---: | ---: |
| `e1d549f1e` | 12.9 s | 12.7 s | 11.3 s | 13.4 s |
| `0deceb7dd` | 17.4 s | 18.4 s | 20.4 s | 18.5 s |
| `708802ecd` | 16.4 s | 17.5 s | 13.5 s | 14.0 s |
| `f91805cc7` | 15.9 s | 13.2 s | 13.2 s | 16.4 s |
| Reviewer reads and searches, total | 218 | 260 | 217 | 203 |
| Slowest complete review | 19.1 s | 21.7 s | 21.8 s | 20.2 s |

Jev missed the window on 78 of 102 requests. Local excerpts were faster
on three diffs but slower on the fourth. The guide generated more lookups.
Provider cache hits, parallel copies and different numbers of findings can
move the last call. These are review times, not author time saved.

Of twelve visible issues, we could substantiate two on the historical
trees. The usual review found conflicting instructions on how many
sentences to use for grouped outcomes. Local excerpts exposed missing
attribution for a reused follow-up. We couldn't demonstrate a dropped
outcome. No variant consistently recovered both issues.

## Reproduce the author runs

Use the [session setup](../README.md#how-well-tenet-works). Each command
starts a new set of pairs with the final instructions. Keep the order
within each command. Each side has 18 turns, 300 seconds and $1 per
attempt. Run on a quiet host for a timing comparison. These exploratory
runs shared the machine, and the order of batches and concurrency varied.

```sh
bun "$sessions" --tenet bin/tenet --at-once 3 --accepted --save "$runs/working-a.json" \
    markdown-sidebar-title rich-fold-labels click-hidden-choice-help sqlparse-window-keys \
    humanize-duration-placeholders itertools-payload-budget attrs-inherited-member-checks
bun "$sessions" --tenet bin/tenet --at-once 3 --accepted --save "$runs/working-b.json" \
    sqlparse-typed-projection tomlkit-generated-preamble rich-flush-blocks markdown-consecutive-references \
    humanize-signed-meter-limits packaging-pinned-preview-policy sqlparse-edited-group-text
bun "$sessions" --tenet bin/tenet --at-once 3 --save "$runs/new-drafts.json" \
    sqlparse-nested-alignment rich-discard-long-lines itertools-window-call-compatibility \
    click-legacy-flag-hooks boltons-sensor-mean attrs-type-name-collisions
bun "$sessions" --tenet bin/tenet --at-once 3 --save "$runs/known-drafts.json" \
    boltons-pickle-headers attrs-inherited-conversion click-catalog-badge \
    tomlkit-nested-export tomlkit-plain-flags attrs-short-circuit-equality
```
