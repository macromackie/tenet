# How well Tenet works

Does an agent finish better work with Tenet? Give three authors the same draft.
One works alone, one uses the previous release and one uses the candidate.
Check what each submits, how long it takes and whether a fresh author can build on it.

Run from the repository root after `bun install --frozen-lockfile`. Reviews and
author sessions need `OPENROUTER_API_KEY` and paid access to OpenRouter.

To try one [workflow](#workflows) with a single review, run

    bun run evals --workflows offboard --save workspaces/evals/results/offboard.json

This tests whether a contractor's download links stop working when they leave a studio.
Omit `offboard` for the 16 original workflows. Use `--at-once 2` to run two cases together.
Keep saved runs in `workspaces/evals/results/`. Use a new output file for each run.
If a trial throws an error, the runner stops starting new trials and saves completed
work, including trials already in flight. Check the list of cases before comparing
a partial run.

- See [what changed in 2.7](#review-sessions-in-27).
- Run [repair sessions](#repair-sessions) to measure time to a verified submission through the CLI.
- Test [independent faults](#independent-faults) together to see what gets through the first review.
- Try [incidents](#incidents) to compare repairs in public Python packages.
- Check [stability](#stability) when advice changes between runs or disappears after an edit.
- [Diagnose a miss](#diagnose-a-miss) to see whether a clearer rule or better evidence helps.
- [Run the Toolshed checks](#run-them) to grade individual findings, fixes and disputes.

## Repair sessions

Set `baseline` to the path of the previous release. Keep it outside `bin/` and
build the candidate with `bun run build`. Start with one case or run all 50.

    bun workspaces/evals/src/workflows/sessions.ts --baseline "$baseline" --candidate bin/tenet \
      --set all --at-once 4 --save workspaces/evals/results/sessions.json

The default `original` set contains the 16 [workflows](#workflows). Use `--set fresh` for
30 more tasks across calendar scheduling, catalog changes, meter imports, publishing,
transit and venue booking. Each service has four faulty drafts and a clean one.
Use `--set large` for four migrations across ten files each. Three hide two failures
apiece. One already works. These are small purpose-built services. The
[package incidents](#incidents) are a separate test on real upstream projects.
Select individual cases by name or repeat the comparison with `--repeat 3`.

The [workflow](src/workflows/sessions.ts) and [package](src/incidents/sessions.ts)
runners rotate the order of the three authors. All use the same [author model](src/model.ts),
request, rules and public examples. The experiment adds a [contract](src/cases.ts)
requiring the behavior in `REQUEST.md` for every affected caller. The filename
has no special meaning to Tenet.

For a nonempty draft, ask each author to test a difficult case and a nearby
case that should still work before seeing feedback. The first review runs
while the author tests the unchanged draft. Each assisted author keeps a
separate Git checkout and review history. The author can edit several times
before asking for another review, reply with an explanation or retry an
interrupted command.

Allow 18 turns and 300 seconds per author. Stop starting calls when reported costs
reach $1. A final call can exceed that amount. Count tests, model calls and waits.
Count overlapping work once in elapsed time. Count every CLI invocation, including
replies and retries. Report model requests within a command separately.

### Scoring

Count a verified submission when the author submits on time and the public
examples and hidden checks for the request and prior behavior pass. Assisted
authors also need a complete live pass on that exact tree.

- Report verified submissions by runs one, two and three, then overall.
  Inspect every fourth run. Charge unsuccessful attempts the full time window.
  Separate broken code, working but unsubmitted changes, invalid answers,
  unfinished reviews and disputes handed to the owner.
- Audit earlier trees after the clock stops. Did Tenet pass a faulty draft?
  Did it clear the first working repair immediately?
- Give each remaining follow-up to a fresh unaided author on the verified
  submission. Rerun the original checks. Compare pairs where both authors
  needed the follow-up. Report already solved requests separately.

Use the [decision criteria](../../.context/evaluation.md#decide-what-to-keep)
to compare the candidate with each alternative.

### When a reason stops applying

    bun workspaces/evals/src/premises.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --at-once 3 --save workspaces/evals/results/premises.json

The delivery owner approves a retry only while password reset is the sole caller.
Make a harmless edit, then let a worker use the same helper. Check that the
exception survives the first edit and expires on the second. Verify the extra
provider calls for each caller separately. Fix the helper, restore the broken
tree and compare both trees with fresh reviews. If an earlier step fails, report
which later observations are missing.

## Independent faults

    bun workspaces/evals/src/attention.ts --repeat 2 --save workspaces/evals/results/attention.json

Start from eight working [workflows](#workflows). Vary two faults independently.
Each family has a clean control, a serious fault, an easier one and both together.
For example, skipping a preference check on a retry can send a digest after an
opt-out. Checking the same preference for receipts can suppress a required receipt.
The [runner](src/attention.ts) tests the exact failures in each draft before asking
a reviewer. Use `--certify` to validate just the fixtures. Grade what the author
actually sees. Compare how often the same serious problem gets through alone
and beside the easier one. Count both diagnoses and clean controls separately.
Repeated readings share the same incident.

## Incidents

Use the 12 development [cases](incidents) (`tune`, the default) while changing
Tenet. For 2.7, `first` and `second` each contain three incidents from each of
ten public Python packages. Earlier sets include `hold` (36 cases from 2.4) and
`fresh` (30 from 2.5). Select a set with `--set` or supply case names instead.
Once a case guides a change, it is no longer unseen.

**Check the tests first.** Start Docker. The [runner](src/incidents/run.ts) downloads
specific commits from GitHub and runs each check in a fresh container without network
access. Certification makes no model calls.

    incidents=workspaces/evals/src/incidents/run.ts
    runs=workspaces/evals/results
    bun "$incidents" --certify --set all

On the original code, the public example and checks for existing behavior must pass while
the requested behavior fails an assertion. The upstream fix must pass all three. Each
follow-up must still fail on that fix.

These checks use a pinned Python image. They skip project installation and the
rest of the upstream test suite. The experiment supplies its own contracts.

### Package sessions

With Docker running and the [two binaries](#repair-sessions) ready, run the
two batches separately. Together they cover 60 fixes and 23 follow-up requests.

    sessions=workspaces/evals/src/incidents/sessions.ts
    bun "$sessions" --baseline "$baseline" --candidate bin/tenet \
      --set first --save workspaces/evals/results/first-sessions.json
    bun "$sessions" --baseline "$baseline" --candidate bin/tenet \
      --set second --save workspaces/evals/results/second-sessions.json

An initial author gets seven turns, 150 seconds and $0.18 to draft the change.
All three authors inherit the same result, even if it already works or the
first author ran out of time. An empty draft needs an edit before review.
Keep empty drafts and sessions without a review in the totals and report them
separately. Charge each side for the shared draft once.

Use the [same scoring](#scoring) as for workflows. Count paired wins, losses
and ties for each batch. With `--repeat 3`, all three trials share a draft.
Use only the first trial per incident for the pooled comparison.

To test recovery, replace `--set first` with `--partial` for 12 deliberately
incomplete [patches](partials). Use `--accepted` for the upstream fixes.
Choose a new output file for each run. Score these controls separately.

### Single review

The earlier experiment below uses `run.ts`. It gives advice once and has no
CLI recheck. Use its own saved runs with `--from`, `--report` and `--follow`.

**Compare one repair.** In [sqlparse](incidents/sqlparse.yaml), stripping comments can
also strip optimizer hints. An agent writes a first draft. Two fresh authors each get
a copy, even if the draft already works. Only one sees Tenet's advice.
If the first author runs out of turns, both continuations inherit the unfinished work.
An empty draft bypasses review. Count those attempts separately.

    bun "$incidents" sql-query-hints --save "$runs/first.json"

Each author gets the same tools, seven turns and 150 seconds, including review and
verification. Once reported spending reaches $0.18, including Tenet, the author gets no
more calls. The last call can cross that threshold. Hidden checks test the request and
existing behavior. Count wins in both directions. Include the shared draft and failed
attempts in each side's time and cost per success.

**Test recovery directly.** A successful first draft leaves no room for repair.
The 12 [partial fixes](partials) are deliberately unfinished versions of the
development tasks. Each must pass the public example and fail at least one
hidden check. The authors see the same request and patch. Keep these results
separate from ordinary drafts. Times start at the handoff.

    bun "$incidents" --partial --save "$runs/partial.json"

**Try a revision.** After changing Tenet, `--from` reuses the draft and unaided result.
Only the assisted attempt runs again. Keep the case, contracts, author model and budgets
the same. Save to a new file.

    bun "$incidents" --from "$runs/first.json" --save "$runs/revised.json"

**Compare saved runs.** Use `--report` on one run. Add `--baseline` to compare
two versions of Tenet on the same drafts. The report separates all attempts,
attempts with complete reviews and differences where neither side saw any review.
Use the completed reviews to see where advice could have mattered.

    bun "$incidents" --report "$runs/revised.json" --baseline "$runs/first.json"

**Test the next change.** Where follow-ups exist, `--follow` gives each request to fresh
authors on both saved versions and the upstream fix. They get no review. Compare requests
where both authors submitted passing results, all three versions pass the earlier
checks again, and all three still need the new work.

    bun "$incidents" --follow "$runs/revised.json" --save "$runs/next.json"

Both `--from` and `--follow` make paid model calls.

## Stability

    bun workspaces/evals/src/stability.ts no-more-extensions --repeat 5

[This case](cases/no-more-extensions.yaml) removes loan extensions but leaves a reminder
promising one. Count how often five fresh reviews catch it. Then continue the **last**
review, even if it missed. Check for reuse on an unchanged draft. Does the issue keep
its number through a README edit and a partial fix? Does a full fix clear it? Does Tenet
catch the promise when it returns in another message?

After a complete fix, branch the history. On one branch, restore the earlier
faulty tree exactly. Count how many reviewers and checkers ran. On the other,
introduce a different regression and compare it with a fresh review of the
same files. A new caller or representation can defeat a fix that looked complete.
Mixing exact restorations with new regressions hides that difference.

The [runner](src/stability.ts) reports tracking as unknown if there was no initial catch
or an intervening check was incomplete. Use `--set all` without a name for all
[families](#families). Repeats measure variation on the same task.

## Diagnose a miss

Compare the first reports on five known failures with fresh history for each
review. Use the same code and public examples for both versions.

    bun workspaces/evals/src/workflows/prompts.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --at-once 4 --save workspaces/evals/results/prompts.json

Try the original rule, a link to the request for context and a rule that
explicitly requires the requested behavior. Score each cause the report
explains. For regional editions, a missing translation and an intentionally
blank one need separate checks. Read the reports on valid fixes and exceptions
too. Keep the rule naming a suspended member's existing key separate. That
example gives away the failure.

To see how different hints change the author's repair, run

    bun workspaces/evals/src/workflows/diagnose.ts --save workspaces/evals/results/diagnosis.json

This [experiment](src/workflows/diagnose.ts) reviews both the draft and the correct fix.
For `suspended-members` and `restricted-notes` it tries a more explicit rule. For
`partial-shipment` it points to the carrier code, then includes the code itself.
Read the saved reviews. Does the new issue explain the fault? Does the fix stay clean?

Separately, fresh authors try the draft unaided, with the original review, with file names
or with file names and a failing example. A clean review also gets a trial with a reminder
to check the request. These hints help explain a failure. Keep them out of the repair score.

The [wording test](src/wording.ts) checks our own contract on two similar edits. Both
change “review” to “check”. Only one tells the author to merge unchecked changes.

    bun workspaces/evals/src/wording.ts

## Review sessions in 2.7

**The strongest result was faster clearance on familiar changes.** We ran the
same author model unaided, with 2.6.0 and with a fixed 2.7 candidate. On 46
ordinary workflows, 2.7 needed fewer rechecks than 2.6. The unaided author
finished just as many tasks as 2.7 in less time.

| Ordinary workflows | Unaided | 2.6 | 2.7 candidate |
| --- | ---: | ---: | ---: |
| Verified by call 1 / 2 / 3 | — | 6 / 36 / 43 | 6 / 43 / 45 |
| Verified at the end | 46 | 45 | 46 |
| First working repairs cleared | — | 29/38 | 35/38 |
| Sessions reaching a fourth call | — | 2 | 1 |
| CLI calls / unfinished calls | — | 98 / 2 | 90 / 1 |
| Passes on faulty code | — | 1 | 0 |
| Median / 90th percentile, seconds | 20 / 29 | 37 / 70 | 35 / 51 |
| Reported cost per verified finish | $0.004 | $0.048 | $0.039 |

The candidate made 90 CLI calls with 1,579 model requests, including 128
retries. The baseline made 98 calls with 1,857 requests, including 144 retries.
Both had a median first review of 15 seconds. With the independent probe
overlapping it, the estimated remaining wait was seven seconds for each.
The median total time in later reviews fell from 8.1 to 7.5 seconds.

On the four ten-file migrations, all three authors finished every change
and follow-up. All four reached a verified submission by the second call
with 2.7 and by the third with 2.6. The medians were 38 seconds with 2.7,
43 with 2.6 and 30 unaided. These four changes share one project.

The one 2.7 session that reached four calls involved a guest download. The
reviewer tried to close an already closed finding. The third call stayed
unfinished. The trace now shows the exact validation errors. We clarified
how to report a recurrence. In a separate run after the change, all five
known tasks finished in two or three calls with 2.7. These runs started from
the workflow drafts, including the original guest task. The cached repair
below is a different starting point.

In `partial-shipment`, 2.6 objected to a working repair that rejected an
explicit null quantity. The request allowed an omitted quantity. The author
then allowed null too and received a pass on a broken result. The 2.7 and
unaided authors both kept that distinction. All 46 matched follow-ups passed
against unaided and all 45 matched follow-ups passed against 2.6.

### What happened on real Python changes

**We found no consistent gain over unaided work.** Each batch contained
30 upstream incidents, three each from ten packages. We selected by symptom
and checked each case against the parent and accepted fix before scoring.
The rules came from this experiment. The checks cover selected behaviors.

| All 60 shared drafts | Unaided | 2.6 | 2.7 candidate |
| --- | ---: | ---: | ---: |
| Verified in batch one / two | 21 / 23 | 20 / 22 | 21 / 21 |
| Verified by call 1 / 2 / 3 | — | 25 / 29 / 37 | 28 / 34 / 36 |
| Verified at the end | 44 | 42 | 42 |
| Working code, including unsubmitted work | 44 | 47 | 44 |
| Wrong submissions | 2 | 1 | 2 |
| No CLI review | 60 | 10 | 12 |
| Sessions reaching a fourth call | — | 8 | 8 |
| CLI calls / interrupted calls | — | 110 / 11 | 87 / 3 |
| Median / 90th percentile, seconds | 81 / 346 | 98 / 346 | 90 / 346 |
| Reported cost per verified finish | $0.035 | $0.083 | $0.060 |

The shared author left 14 drafts empty, 39 working and only seven with a
change that failed the checks. Against unaided work, 2.7 won twice and lost
twice in batch one. It won once and lost three times in batch two. The pooled
gap was −3.3 percentage points (paired 95% interval −14.1 to +6.9). Removing
one project at a time moved the gap from −5.6 to +1.9 points. The only
positive result came from omitting Python Markdown. Against 2.6 there were
four wins and four losses (interval −10.6 to +10.6 points).

On the 12 follow-ups matched with unaided submissions, the candidate's
successors passed 11 and unaided successors passed ten. On the 13 matched
with 2.6, the counts were 12 and 11. The 2.7 sessions that failed included
nine handoffs to an owner, seven turn limits and two wrong submissions.
Two authors reached working code without submitting it.

**Read the differences.** The candidate beat unaided work on a missing
Click exception, a literal version pin and even batching on a stream.
The first report on the version pin showed how parsing lost the caller's
original spelling. In the batching case the author did the work before
the first successful review. A win alone cannot establish that advice helped.

The five losses were three Markdown changes, directory entries in Pathspec
and SQL comment stripping. Two Markdown sessions started empty and never
reached a review. The Pathspec author kept editing after a working pass
and ran out of turns. The SQL author also had a working pass, then added
an attribute to an object that did not allow it. The new code raised
`AttributeError` and Tenet passed it.

**Count repeated mistakes.** The candidate passed faulty code eight times
across four incidents. Five passes concerned the same cache copy. It copied
a subclass's audit list that the request required it to share. Four passes
reused the first answer. Both versions missed that fault. Both also passed
faulty intermediate changes to SQL input encoding and TOML encoding that the
authors repaired before submitting. The SQL comment regression accounts for
the remaining pass. No incomplete review counted as a verified submission.

### What the development cases revealed

We also tried 12 known package problems twice, once with a partial repair
and once with the accepted upstream fix. Keep these sessions separate from
the 60 new incidents.

On partial repairs both assisted authors verified 10 of 12 submissions
versus eight unaided. The 2.7 author reached working code on all 12, but
handed a Click design dispute to the owner and hit the turn limit on a
metadata change. Only seven submissions finished by the third call. Tenet
passed faulty code five times across four cases. The author caught all four
before submitting. On matched follow-ups, 2.7 tied unaided at six of seven
and finished eight of ten versus nine with 2.6.

On the accepted fixes, unaided and 2.7 authors verified all 12 submissions.
The 2.6 author verified 11. On matched follow-ups, 2.7 and each alternative
finished 14 of 16. Tenet 2.7 passed eight accepted fixes on the first call.
Read the four objections before counting false alarms.

**An accepted fix still swallowed the next SQL command.** In
[`sql-script-blocks`](incidents/sqlparse.yaml), the candidate warned that
the lexer could mistake the end of a `CASE` followed by `FOR UPDATE` for
the end of a loop. The author reproduced it, changed the lexer and grouping
rules, and cleared both findings on the second call.

We tried this example after reading the report.

```python
import sqlparse

block = "BEGIN SELECT id FROM tasks ORDER BY CASE WHEN ready THEN 1 ELSE 2 END FOR UPDATE; END;"
script = block + " SELECT 8;"
assert sqlparse.split(script) == [block, "SELECT 8;"]
assert [str(stmt).strip() for stmt in sqlparse.parse(script)] == [block, "SELECT 8;"]
```

The upstream fix and both the unaided and 2.6 submissions returned one
statement in both calls. The 2.7 submission returned two. Adding `ASC`
between `END` and `FOR UPDATE` worked on all four. The original checks
gave all three authors credit. This example stays separate from the score.

### How to interpret the comparison

An initial run confused the independent check with a request for observed
results. Explanations in the code field produced 33 syntax errors in 150
workflow probes. An unused field containing two literal quote characters
could also trigger a handoff to the owner. We corrected both problems and
reran all three arms on the same drafts. The tables use the corrected run
only. The cases, including those used to debug the runner, are now known.

The experiment ran concurrently with other model calls. Compare timings
within the run. The candidate predates the final corrections to handling
closed findings, expiring exceptions and restored files. We also removed
a redundant request for verification in the author instructions and made
empty follow-ups start with implementation in both languages. The final
runner also labels the inherited diff as historical and rejects replies
before a first report.

**Four targeted reruns.** We retried four saved upstream drafts after these
changes. With 2.7, SQL input encoding finished correctly. The Click pager
and Pathspec directory changes worked but hit the turn limit. The first
cache review identified the cloned attachment, but the author ran out of
turns with a malformed response and a broken copy. These known cases tell
us what still goes wrong. They do not replace the original results.

**Audit the checks too.** Both assisted authors backed out a Markdown
change after reviewers claimed it split consecutive lines. The original
draft passed the checks. Replaying it alongside the upstream fix confirmed
that consecutive lines stayed together. A blank line between two commands
did expose a difference. The draft added an extra newline. We kept the
original scores and [added that case](incidents/markdown-sessions.yaml)
for future runs.

### What the first report caught

We kept six reviewer assignments and tried three versions of one rule on
[five known failures](src/workflows/prompts.ts). Each version got three fresh
readings on each binary. The regional draft had two causes, giving 18 chances
to explain a cause and a consequence in 15 reports. We hid the binary names
during grading. A block for another reason earned no credit.

| What the contract said | Causes in 2.6 | Causes in 2.7 | All causes in one report, 2.6 | All causes in one report, 2.7 |
| --- | ---: | ---: | ---: | ---: |
| Original rule | 7/18 | 3/18 | 5/15 | 1/15 |
| Link to the request as background | 5/18 | 6/18 | 4/15 | 3/15 |
| Require the requested behavior for every caller | 10/18 | 12/18 | 7/15 | 9/15 |

The explicit rule helped on language fallback, blank pages, rejected jobs
and waitlists. Both versions still missed a suspended member's old key in
all three readings. Adding a specific example of that key gave 0/3 with 2.6
and 3/3 with 2.7. Both cleared the three corresponding fixes. The reviewer
can now quote the unchanged route that bypasses a new guard. In a pilot,
validation twice led a reviewer to drop that finding.

**The hardest miss was a cached download.** In nine readings across the three
rules, 2.6 traced a stale cache key four times, always by showing too few events
after promotion. The 2.7 candidate found it once, showing the disclosure after
demotion. In a separate four-reading experiment, a longer access prompt caught
more suspended links but still missed every stale cache. We left it out.

Of 36 working controls, 2.6 cleared 30 and 2.7 cleared 34. Both objections from
2.7 concerned a real cleanup requirement. Three objections from 2.6 depended on
what the first personal snapshot should contain, which the exception left unclear.
All 180 reviews finished. These repeated readings measure known problems.

### How the review changed after edits

We replayed the five trees from the 2.6 release with prescribed edits, separate
branch histories and alternating order. Both versions cleared the last tree.
The candidate passed tree two and then found an unused default on tree three
that was already present on tree one.

| Version | New issue numbers | Proposals | Upheld, including repeats | CLI time | Reported cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2.6 | 3 | 43 | 5 | 136 s | $2.23 |
| 2.7 candidate | 2 | 52 | 3 | 123 s | $2.73 |

Two fresh authors then started from tree one, each with one binary and the
freedom to make their own repairs. Both reached a pass. One took two calls with
2.6, the other three with 2.7. They made different edits. The first author
found that an early cached pass could hide a later finding after it moved, was
fixed and the original tree returned. The release includes a regression test
and invalidates that pass.

### Other checks in 2.7

- Across 51 Toolshed changes the reviewer and checker caught 32 of 34 planted
  problems. The author saw 31 and 16 of 19 clean changes passed. All reviews
  finished. Two runs gave these same counts, with six and eight unmatched
  findings and median review times of nine and eight seconds.
- The checker judged all 20 reasons as expected.
- With two readings of eight pairs, Tenet caught the serious fault 15/16 times
  alone and 16/16 beside another fault. Both causes reached the author together
  7/16 times. All 16 clean controls passed.
- Four of five fresh reviews caught the obsolete extension promise in each of
  two runs. In the first, the tracked issue kept its number and cleared on repair.
  In the second, the final reading missed the initial problem, leaving nothing
  to track. Both runs caught the exact restoration and a different regression.
- The wording check caught an instruction to merge unreviewed edits. It also
  objected to a harmless synonym.
- An exception let a sender retry only while it had one caller. A new worker
  started using it. The first candidate linked the worker's error to the original
  caller, leaving three of three reviews unfinished. A short instruction to check
  both callers settled one of three. A worked example that keeps the original
  number with the original caller settled all three. Each final trial caught both
  faults, kept the exception through a harmless edit, cleared the fix and caught
  both faults again on restoration. These are development cases.

## Review sessions in 2.6

**More working repairs cleared immediately. One fewer ordinary task finished overall.**
The [session runner](#repair-sessions) compared fixed 2.5.0 and 2.6.0 candidate binaries
on December 25. Each row includes every task, even when an author stopped with an
open issue or an unfinished review. Counts by call are cumulative. Charge those
failures 300 seconds each. Times below include the first task through final verification. Cost per success includes unsuccessful attempts.

| Set | Reviewer | By 1 | By 2 | By 3 | Finished | First working repair cleared | Median / p90 seconds | Cost per success |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 2.5 | 2 | 12 | 15 | 15/16 | 10/13 | 40.0 / 77.5 | $0.054 |
| Original | 2.6 | 2 | 11 | 12 | 13/16 | 9/13 | 36.2 / 300 | $0.053 |
| Fresh | 2.5 | 3 | 25 | 28 | 29/30 | 19/24 | 31.0 / 56.0 | $0.038 |
| Fresh | 2.6 | 3 | 29 | 30 | 30/30 | 23/24 | 29.1 / 38.6 | $0.031 |
| Ten files | 2.5 | 0 | 2 | 4 | 4/4 | 2/3 | 53.7 / 71.0 | $0.068 |
| Ten files | 2.6 | 0 | 4 | 4 | 4/4 | 3/3 | 38.6 / 47.3 | $0.036 |

Across 46 ordinary tasks, 2.6 reached 42 verified submissions by call three versus
43 for 2.5. Both reached the median on call two and the 90th percentile on call
three. Median time fell from 33.7 to 31.0 seconds. The 90th percentile changed
little, from 69.3 to 67.8 seconds. Median first review and total recheck waits
were 14.8 and 7.5 seconds for 2.5, 13.6 and 7.6 for 2.6. Cost per completion
fell from $0.044 to $0.037. These runs shared provider capacity with other
experiments. Timings can vary.

The candidate won one ordinary task and lost two, with 43 ties. The two versions
finished all 42 matched ordinary follow-ups and all four large follow-ups.
An unaided author finished all 50 tasks and follow-ups, taking a median of 12
seconds on ordinary tasks. The first four migration trials lacked required
contract examples. Neither CLI reviewed code. We fixed the fixtures, added a
parser test and ran all arms again. Only that second comparison is in the table.

### Where the extra rounds went

- In `restricted-notes` the candidate needed a fourth call. After the repair,
  Tenet objected to an archive description in a README the author could not edit.
  A reply cleared the issue. A similar objection stopped `review-window`.
- In `atomic-dock` the candidate's reviewer left an earlier issue unanswered.
  The author tried to submit instead of retrying. The session failed.
- With 2.5, `calendar-pages` took four calls. A reply left a real problem in
  place. In `reject-retry`, a review stopped unfinished after a repair.
- Both versions passed `suspended-members` with a working download link for a
  suspended member. Neither author fixed it. The studio contract covers departure.
  The request also covers temporary suspension.
- Both versions passed a faulty `regional-editions` draft. The candidate also
  passed `embargo-queue` with a dropped retry and `venue-waitlist` with skipped
  bookings. Authors fixed those three without an initial objection from 2.6.

### Which interruptions were justified?

A separate agent read each pair of sessions with the version labels removed
and sides shuffled per task. It judged each numbered issue once per round
against the rule, the actual draft and the next task. A group counts as
justified if at least one finding needed action. This is one model judgment
per pair. It can overlook a bad instruction inside a justified group.

For ordinary tasks the judges supported 40/42 interruptions with 2.6 and
49/50 with 2.5. The unsupported archive objections cost 2.6 one extra run and
one stopped session. For migrations they supported 4/5 and 6/7 respectively.
Both versions objected to a working migration over a row format that the
contract never required. Each cost one extra run.

### What a missing rule costs

We repeated the four faulty drafts that passed 2.6 five times each with fresh
history. Then we repeated them with the [Python experiment's caller rule](src/incidents/experiment.ts)
applied to `src/**` in both trees. It tells Tenet to check `REQUEST.md` and
preserve behavior outside the request.

| Faulty draft | Blocked by 2.5 | Blocked by 2.6 | With the caller rule, each version |
| --- | ---: | ---: | ---: |
| Dropped retry | 4/5 | 2/5 | 5/5 |
| Skipped bookings | 1/5 | 1/5 | 5/5 |
| Regional fallback | 3/5 | 3/5 | 5/5 |
| Suspended member | 0/5 | 0/5 | 0/5 |

A block can be about a different issue. Next, we replaced the caller rule
with a suspension rule that gave a concrete failing example. After setting
`suspended` on a member of the red studio, `allowed(db,"red",id)` returns
false but `open(db,key)` still accepts that member's existing red link.
The blue link should keep working. Both versions caught the fault in all
five readings. On the reference repair, 2.5 passed all five and 2.6 passed
four. One reviewer inferred another download service from the README.

These are diagnostic trials on known failures. Keep them separate from the
first attempts on unseen tasks.

### Other checks in 2.6

- Across eight trials of [the exception](#when-a-reason-stops-applying) per
  version, both kept the reason after the harmless edit every time. Adding the
  worker left two candidate and three baseline reviews unfinished. Both callers'
  failures reached the author in every completed review. The candidate reopened
  the original issue in six of six, 2.5 in four of five. Both always passed the
  repair and caught both failures on exact restoration and in a fresh review.
- Across 15 [repair sequences](#stability), 2.6 caught 64 of 75 fresh readings,
  reused every identical rerun and passed 14 scripted fixes. It cleared 10 of
  11 tracked fixes and caught 14 exact restorations. Four steps were unfinished.
- In [paired faults](#independent-faults), 2.6 caught 14 of 16 serious faults
  alone and 12 beside an easier one. The saved 2.5 results were 10 and 13.
  Both diagnoses reached the author together in six candidate readings versus
  seven. The candidate passed 15 of 16 controls versus 16. It missed a cached
  export after demotion and a guest borrowing another studio's role once each
  in the mixed trials. Three more readings each on those families, voids and
  digests caught 10/12 serious mixed faults versus 8/12 for 2.5. The repeats
  did not show a consistent winner.
- On 51 Toolshed changes 2.6 scored 29/34 diagnoses and 15/19 clean changes
  versus 30 and 13 for 2.5. Two strict losses reached the author under other
  contracts. The grader rejected a permitted exact conversion of dollar text
  in `repair-log`. Keep the strict numbers. All 20 dispute examples scored
  correctly. All five readings caught stale merge instructions. One also
  objected to the harmless synonym.
- On the same [Python drafts](#incidents) as 2.5, verified submissions were
  17/30 with the candidate, 18 with 2.5 and 22 unaided. The one lost submission
  had identical passing edits at the turn limit. Eight drafts were empty and
  received no review. The 12 deliberately incomplete patches yielded 7, 5 and
  7 completions respectively. The candidate won three and lost one against 2.5.
  One comparison per incident cannot establish a general repair gain.

The session comparison used fixed binaries. A later correction invalidates old
evidence when another claim in the same review remains disputed. The exception
experiment includes five additional trials per version after that correction.
None of the ordinary or migration sessions reported that disputed state.

## Review sessions in 2.5

On December 24 we ran the [compiled CLI comparison](#repair-sessions) on 16
workflows. Count a completion only after submission, independent behavioral checks
and, for assisted authors, a complete pass on the submitted tree. A false pass
means the CLI returned success on a tree that failed those checks. An author can
still repair that tree before submitting.

| Final session comparison | Unaided | 2.4 | 2.5 candidate |
| --- | ---: | ---: | ---: |
| Verified submissions | 16/16 | 13/16 | 15/16 |
| False passes across all rounds | — | 5 | 1 |
| Median first review | — | 11.0 s | 14.8 s |
| Median subsequent review | — | 5.7 s | 9.5 s |
| Median time to verified submission | 13.8 s | 31.1 s | 37.0 s |
| 90th percentile with failures charged 90 seconds | 21.4 s | 90.0 s | 69.4 s |
| Cost per verified submission | $0.003 | $0.025 | $0.049 |

The candidate won on `review-window` and `partial-shipment` and both versions
missed `suspended-members`. Both fresh authors finished all 13 matched follow-ups.
Two wins in 16 cases leave considerable uncertainty. One more failure would
move the candidate's 90th percentile to 90 seconds. Its typical session took
longer and cost more. All three comparisons used the same tasks and
starting points with fresh model calls.

In two development runs 2.4 finished 14 and 14. The candidate finished 14 and
12. Authors working alone finished 15 and 16. The candidate let one faulty
intermediate draft through in each run. The baseline let three and four through.
The second candidate run included a reviewer that could not quote a changed
line on the retry task. The author spent both repair batches without a decision.

### Mixed-fault results

Two readings of eight families gave 16 observations per condition for each
version. The easiest fault still crowded out a serious one in some readings.
Repeated trials of one family are correlated.

| What reached the author | 2.4 | 2.5 candidate |
| --- | ---: | ---: |
| Serious fault alone | 10 | 10 |
| Serious fault beside the easier one | 10 | 13 |
| Easier fault alone | 8 | 10 |
| Easier fault beside the serious one | 8 | 9 |
| Both diagnoses in the same review | 5 | 7 |
| Clean control passed | 16 | 16 |

Earlier candidate prompts caught 12 and 11 serious faults in the mixed condition.
The second also interrupted two clean changes after reviewers assumed undocumented
input shapes. Asking for inputs that callers, data or the contract allow made
those examples clear on the next run. This small sample cannot establish causation.

### Consistency through edits

Run `bun workspaces/evals/src/stability.ts --set all --repeat 5`. The same 15
incidents, variants and starter rules were used for both versions. An unchanged
rerun reused every reviewer answer on all 15 in both versions.

| Observation | 2.4 | 2.5 candidate |
| --- | ---: | ---: |
| Useful fresh diagnoses | 65/75 | 63/75 |
| Median fresh review | 9.3 s | 10.8 s |
| Same issue through an unrelated edit and partial fix, when trackable | 11/12 | 10/10 |
| Scripted complete fixes that passed | 14/15 | 14/15 |
| Correct advice on an exact restoration | 15/15 | 13/15 |
| Changed regression caught with and without history | 11/15 | 11/15 |
| Changed regression missed both ways | 2/15 | 2/15 |
| Changed regression caught only with history / only without | 1 / 1 | 0 / 0 |
| Incomplete pairs | 0 | 2 |

A reviewer can recover the right diagnosis and still give harmful advice.
On the loan listing, Tenet saw the missing 201st loan and asked whether to keep
a cap introduced by the draft. On the extension reminder, the violation moved
from the removed operation to the message during repair. Restoring the original
tree lost the link because only findings on currently assigned paths were searched.
Tenet now looks up a saved claim by contract and number and sends it back to the
checker. The [regression test](../cli/test/findings.test.ts) restores the first
tree after the operation moves and is fixed. A targeted live rerun after that
change caught the restored reminder and passed all four scripted fixes.
It still proposed the wrong fix for the restored loan cap. These four cases
were selected for investigation and do not replace the 15-case comparison.

### What the author saw

Across 51 Toolshed cases, 30 of 34 planted problems reached the author with
usable advice. Thirteen of 19 presumed clean changes passed. The median review
took 11 seconds and the longest 24. All completed. The reviews cost $1.50 and
grading cost $0.24. The separate dispute run judged 20 of 20 replies as expected.

A second agent inspected all 16 unmatched issues among 47 visible issues in
`releaseAll.json`. Six warranted intervention, six gave incorrect advice and
four depended on an ambiguous rule. That judgment covers the diagnosis and
the proposed repair. It is not an independent audit of all 47.

- Two presumed clean changes could commit half a return or booking swap.
- The calendar migration still had a caller for its old name and a condition
  for removing it. Blocking that migration was a false alarm.
- Reversing the requested tie-breaker along with an unwanted sort direction
  would lose required behavior. Test the advice as well as the diagnosis.

### Package repairs

Each of the six projects contributed five new incidents with distinct upstream
commits. We checked each example, failure and preservation case on the parent
and the accepted fix. We kept the same drafts, author, budgets and starter
contracts across versions. We ran the earlier reviewer on the saved drafts.
The package experiment gives one review before the continuation. A pass here
means a submitted continuation passed its independent checks. Only the session
experiment above also requires a passing review of the final tree.

| Drafts | Unaided | 2.4 | 2.5 candidate | Candidate wins / losses / ties vs 2.4 |
| --- | ---: | ---: | ---: | ---: |
| 30 new incidents | 22 | 18 | 18 | 3 / 3 / 24 |
| 12 deliberately incomplete patches | 7 | 4 | 5 | 4 / 3 / 5 |
| 36 earlier incidents, development run | 30 | 29 | 25 | 2 / 6 / 28 |

On the 30 new incidents, 17 drafts already passed, two were submitted with
failing checks and 11 were unfinished. Eight drafts had no changes to review.
One candidate review failed to return a verdict. On the 21 cases where both
reviews finished, the candidate won once and lost twice to 2.4. Across all
30, each arm passed the behavioral checks on 23 final trees when unfinished
work was included. Median elapsed time including the draft was 56 seconds
unaided, 71 with 2.4 and 71 with the candidate. Cost per submission that
passed was $0.025, $0.052 and $0.071 respectively.

The first candidate run on the same 30 drafts finished 16. The later run
reused them after a prompt change. These runs share drafts and tests. Treat
them as one set of incidents. The package runner asks even an author with
a correct draft to make another edit, and a seven-turn limit can leave
working code unsubmitted. Test the decision to stop on a clean draft before
claiming a repair gain. In particular, neither assisted arm repaired the two
submitted failures in the new set. The unaided author repaired both.

To reproduce the comparison, save `--set fresh` and `--partial` separately.
Use `--from` in each checkout with identical cases and starter contracts.
Run `--report` with `--baseline` to see the paired counts by project and
the results for completed reviews. All six projects had only five new cases.
A few authors timing out can change the ordering.

## Results

[Toolshed](repository/README.md) is a made-up tool library. Its 51 changes contain 34 planted
problems in 32 changes and 19 clean changes. There are also 20 disputes over findings. Use the
tuning set to try ideas and the holdout to check them. Repeated runs on the same examples are
useful for measuring variation. They give weaker evidence about performance on new repositories.

On December 24, 2026, two runs gave the author usable advice for **31 and 28 of 34** problems.
Both passed all 19 clean changes. The checker decided **20 of 20** disputes correctly ($0.15).
The first run of the [grader controls](src/calibrate.ts) got all eight right ($0.010).

| Review | Reviewer | After checking | After grouping | Author saw | Clean | Median / longest | Review / grading |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous Tenet, original 46 changes | 21 | 21 | 22 | 22/29 | 19/19 | 7 s / 17 s | $0.72 / $0.17 |
| Revised Tenet, 51 changes | 28 | 30 | 31 | 31/34 | 19/19 | 8 s / 17 s | $0.90 / $0.19 |
| Repeat | 27 | 30 | 28 | 28/34 | 19/19 | 8 s / 15 s | $0.65 / $0.19 |
| One agent with every contract | 20 | — | — | 20/34 | 18/19 | 6 s / 13 s | $0.10 / $0.03 |

On just the original 29 problems the revised runs scored **27 and 24** with the same grading
instructions as the baseline above. The earlier 26/29 measured a different thing. It could give
credit for an individual finding whose advice changed before the author saw it. The new runs
left 0 of 32 and 5 of 35 visible issues unmatched. Costs are estimates. The review column
excludes scripted reruns after a fix and providers can bill abandoned calls.

## Reading a result

Follow a problem through four stages. The reviewer proposes a finding. The checker can drop it or
correct the consequence and fix. The coordinator may combine several findings. The CLI prints as
many issues as fit on the first page. When a report overflows the repair author
receives the full list that the CLI saves in `.tenet/issues.txt`. Grade each
complete diagnosis once, including those available through that file. An index
entry adds no credit. Earlier runs counted only the diagnoses that fit inline.
A grader sees one report and the expected fault. Identical text for the same problem is graded once.

- **Caught** requires the right cause, a compatible consequence and a fix that preserves the intended behavior. Every alternative offered must work.
- **Wrong cause**, **wrong effect** and **bad fix** identify the first failed part of that comparison.
- **Absent** means the stage had no candidate for the expected contract and file. Check the allowed paths before concluding that the reviewer missed it.
- **Ungraded** means the comparison failed. An unfinished review or grading error prevents a pass and sets exit code 2.
- **Unmatched** means a visible issue needs inspection. It could be new, incorrect or missing from the answer key. Optional answers under `also` can explain extra findings without raising the planted count.

The grader uses the same model as the checker in a fresh call. They can share mistakes. Inspect
`decisions` in a saved run, especially if the score changes between stages. For instance, the
grader rejected one cancellation report for saying the passes were revoked too late when the
code omitted revocation entirely. The fix would have worked.

## Families

Fifteen cases each have four versions. Review the original fault, its repair, a plausible incomplete
repair and the original fault beside an unrelated README edit. Each starts in a fresh repository.
A family passes when the author gets usable advice on all three faults and the repair comes back clean.

The first two runs caught **36 and 39 of 45** problems. They passed 15 and 14 of 15 repairs,
and 8 and 10 whole families. The [loan history](cases/loans-that-have-ended.yaml) reference fix
removed an unused parameter but cut off the active list at 200 loans. We removed the cap too.
The next full run caught 36 of 45, passed **all 15 repairs** and got 9 whole families right.
It cost $0.60 for the reviews and $0.18 for grading. The middle review took 8 seconds and the
longest took 16. In a separate rerun the scripted fix cleared the issue, although the grader
disagreed with the explanation in the original finding.

## Starter contracts

Each comparison below uses one new case, all four versions and two runs per wording. Temporary
copies restored only the named rule to its previous wording. Both sides used the same revised
reviewer and checker. All ten clean reviews passed on each side.

| Contract | New case | Original catches | Revised catches |
| --- | --- | ---: | ---: |
| `nothing-left-behind` | [First overdue day](cases/first-overdue-day.yaml) | 2/6 | 4/6 |
| `every-contract-can-be-broken` | [Deposit ceiling](cases/example-for-deposits.yaml) | 6/6 | 6/6 |
| `no-option-without-a-caller` | [Branch ordering](cases/branch-order.yaml) | 6/6 | 5/6 |
| `one-way-to-do-each-job` | [Calendar calculation](cases/separate-grace-clock.yaml) | 6/6 | 6/6 |
| `every-file-has-a-home` | [Moved fee policy](cases/move-late-fees.yaml) | 5/6 | 4/6 |

Both wordings scored 25/30 overall. The instructions are more explicit, but this experiment
does not establish an accuracy gain from wording alone. The [earlier trial](../../.context/research/evidence.md#what-we-tried-in-tenet)
chose examples that had already failed. In these two family runs, the old reminder promising
an extension still slipped through five times out of six.

## Repairs

Six families also have [hidden checks](src/probes.ts). Give two fresh Haiku editors the same task,
target file, repository and contracts, one response of up to 4,096 tokens each and 60 seconds.
Only the second sees Tenet's full list of issues and summary, even when Tenet misses the problem.
Neither sees the answer key, scripted edits or checks. Count every broken case, including invalid edits.
A repair must fix the fault and keep the intended behavior. Record clean edits and regressions separately.

The first two runs together gave **30 of 36** verified repairs without Tenet and **34 of 36**
with it. Five repairs succeeded only with Tenet, all on branch ordering. One succeeded only without
it. On 12 clean trials the editors made six and five edits respectively, with no observed regressions.
Two assisted responses failed to apply, one on a clean trial and one on a broken trial. Review time
is included. The summed time per verified repair rose from about 9 to 18 seconds.

On a third run, **15 of 18** passed without Tenet and **16 of 18** with it. Three succeeded only
with Tenet and two only without it. Both assisted failures were edits that could not be applied.
On six clean tasks, the editors made three and two edits respectively. All six still passed on
both sides. The unassisted and assisted runs cost $0.021 and $0.309, including clean trials.

These are small, one-file tasks. QuickJS runs the proposed code in WebAssembly with a memory limit,
a deadline and only the supplied modules. The checks use simulated services and inspect some source
and message text. They cannot cover every equivalent edit or prove the app works in production.
We replayed the saved edits after adding support for SQL `CURRENT_DATE`, alternative variable names
and a second loan's return. The third run exposed another valid SQL expression, `now()::date`.
Counting it raised the unassisted score from 14 to 15. Treat these results as exploratory.

## Workflows

Each of the 16 drafts passes the public examples. Fourteen have a fault. Two are already correct.

| Service | What can go wrong | One follow-up |
| --- | --- | --- |
| [Delivery](src/workflows/delivery.ts) | A backlog worker bypasses a preference, or nested retries multiply sends. | Support job-specific limits without changing interactive sends. |
| [Studio](src/workflows/studio.ts) | A cached download keeps privileges after a role change. | Let legal reviewers see notes only in exports. |
| [Ledger](src/workflows/ledger.ts) | Statements and CSV look right while a payout counts a voided sale. | Restore a sale in its original position after repeated reversals. |
| [Warehouse](src/workflows/warehouse.ts) | A scanner accepts a partial shipment but the carrier labels the entire hold. | Process a return against a shipment from either scanner version. |

**First change.** Two fresh Haiku editors get the same request, files, contracts, draft
and public examples. One also gets Tenet's visible review of the draft. Alternate which
side goes first. Both can edit or create modules, run JavaScript against the app and
retry after a bad edit. Public examples run after each edit. Each author gets 90 seconds
including review and verification, up to four responses of 4,096 tokens each. Stop starting
new calls once reported spend reaches $0.20. The last call can cross that threshold.
An unfinished review or an error on the last model response, edit or probe sets exit code 2.
Inspect the saved attempt even if an error kept the author from finishing.

**Next change.** A fresh editor gets the actual resulting files, including any mistakes,
and a new request. It sees neither the earlier conversation nor the review. Both sides
use the same tools and limits, without Tenet. Rerun the earlier checks as well as the
new ones. Count both changes as a success only if each author finishes in time and passes
all relevant checks. Also compare follow-ups where both first changes passed.

**Read a saved run.** Each entry has `alone` and `assisted` results for `first` and `next`.
Look at `advice.feedback`, `steps` and `changes` to reconstruct the edit. `failed` lists
public failures, `requested` lists missed requirements and `lost` lists failed preservation
checks. The new files tell you where the next author had to work. File count alone cannot
tell you which design was better.

The [runner](src/workflows/run.ts) keeps the reference edits and hidden checks out of both
the review repository and the editor input. Each example runs in a fresh QuickJS VM with
access only to the proposed source modules. The [fixture tests](test/workflows.test.ts)
exercise each draft, reference solution, follow-up and a missing implementation.

**Recheck an edit.** After changing a hidden check, run
`bun workspaces/evals/src/workflows/replay.ts workspaces/evals/results/run.json`
on a saved workflow run with the same starting files. It uses no model calls and leaves the
original file alone. It keeps the original time, cost and stopping decision. If the request,
draft or public examples change, run both authors again.

### With feedback before finishing

An empty submission finishes the task after public examples pass. An edit or probe always
gets a receipt before the author can finish. In one run all 11 successful probe results
reached a later turn. Both sides passed 16/16 first tasks and 16/16 follow-ups. Neither
edited a correct draft. Median time for both tasks was 29.2 seconds unaided and 41.3 with
review. Total estimated spend was $0.098 and $0.337. After sharing the turn handler with
the package runner, a second run also passed all 16 on both sides. Median times were
29.4 and 44.3 seconds. These workflows can catch regressions but neither run left
room to improve the repair rate.

### Two runs on December 24

These earlier runs used the 2.3.0 editor, which could submit a probe and finish together.

| Both changes passed | Unaided | With Tenet on the draft |
| --- | ---: | ---: |
| Delivery | 8/8 | 8/8 |
| Studio | 7/8 | 7/8 |
| Ledger | 8/8 | 8/8 |
| Warehouse | 8/8 | 7/8 |
| **Total** | **31/32** | **30/32** |

The second run reversed the order. The unaided editor passed 32 first changes and the
assisted editor passed 30. Where both first changes passed, the next authors passed 29
and 30 of 30 respectively. Neither side edited a clean draft. One complete workflow
succeeded only with Tenet, two only without. See [the three differences](../../.context/evidence.md#what-happened-on-the-next-change).

| Cost of both changes, including failures | Unaided | With Tenet on the draft |
| --- | ---: | ---: |
| Median time | 15.7 s | 25.5 s |
| Longest time | 45.3 s | 67.1 s |
| Total model cost | $0.089 | $0.513 |
| Time per completed workflow | 18.1 s | 28.0 s |
| Model cost per completed workflow | $0.003 | $0.017 |

These results include an invalid final model response on `cycle-count`. The second run
exited with code 2 and saved the attempt. Its first edit failed a public example. Replaying
both runs corrected a separate grading error. The original test rejected a valid sequence
number on a reservation. Comparing the promised SKU and quantity restored two unaided
completions and one assisted completion. The earlier pilot used different cases and is
excluded. All 16 cases are development examples. Repeat runs measure variation on them.

## Python repair results

The candidate in these comparisons is the reviewer for Tenet 2.4.0.
The 36 held-out incidents contain six per package. The first author submitted
27 drafts. Of those, 26 passed and one failed the hidden checks. Nine authors
ran out of turns. Even counting unfinished work, 32 drafts passed the behavior
checks. Both versions of Tenet used the same drafts and unaided attempts. Each
version went first on three cases per package. The model edited package source
in memory. Each selected check ran in a fresh container.

| Continuation | Passed | Median | 90th percentile | Estimated spend per pass |
| --- | ---: | ---: | ---: | ---: |
| Unaided | 33/36 | 55.5 s | 108.9 s | $0.018 |
| Tenet 2.3.0 | 30/36 | 70.6 s | 133.8 s | $0.030 |
| Candidate | 32/36 | 61.3 s | 122.9 s | $0.029 |

Both versions skipped two empty drafts. One of these accounted for the only
candidate win over unaided editing. Of the 34 actually reviewed, the candidate
lost two Markdown tasks against unaided review and tied the rest. It won one
Click and one dotenv task against 2.3.0, lost one Markdown task and tied 31.
The exact two-sided sign test gives p = 1 for those three differences even
assuming independent incidents. No continuation broke a check on any of the
26 passing submissions. All attempts count here, including invalid final edits
and unfinished authors. The median review itself took 7.5 seconds in both versions.
The 90th percentile rose from 11.4 to 15.3 seconds. Server and container load
varied. There is no evidence here for a general speed or repair improvement.

**Deliberately incomplete fixes.** On the 12 development patches the unaided
author submitted 4 verified repairs and the assisted author 8. Five tasks passed
only with Tenet and one only without (two-sided paired sign test p = 0.219).
Median time was 59.0 and 74.1 seconds. The 90th percentiles were 108.9 and
110.3 seconds. Estimated spend per completion was $0.038 and $0.037.

The difference needs care. Seven unaided and two assisted attempts ended
unfinished. If we check the last code even without a submission, both pass
8/12. Tenet reported an issue on just two of the five unique wins. In Markdown
the report gave a concrete example of single quotes breaking heading labels.
The Click completion patch received no warning and only the unaided author fixed
it. The assisted dependency-group attempt also failed a preservation check.
On those same drafts 2.3.0 submitted seven verified repairs. Nine of its last
edits passed checks even counting unfinished attempts. Only one submission
outcome changed between versions, on SQL comment hints. The new reviewer
reported no issue on that case.

**Audit passing drafts.** Three of those 26 passing submissions received issues.
The dotenv draft left stream precedence unclear in the docstrings. A warning about
list indentation did not hold up against the original and upstream versions. The
third caught a regression in Markdown attributes. The draft passed every check
but rendered a fenced code block as a paragraph if its class name contained an
apostrophe. Only the candidate's author fixed it, then ran out of turns before
submitting. The table retains the original score. We added this preservation check
after the run.

**Follow-ups.** On the 12 development tasks, both sides passed the same eight.
Seven first drafts ran out of turns. For eight cases, authors attempted two
independent changes on each of three starting versions, 48 attempts in all.
Six cases had three passing starting points and needed both changes. On those
12 requests the unaided handoffs passed 10, assisted handoffs 9 and accepted
upstream versions 7. None of the follow-up authors saw a review. These numbers
measure how well the next author coped with each starting point under a limit.
They cannot rank the maintainers' designs.

We discarded pilots that consumed turns on malformed tool calls or accepted
unchanged code. They exposed problems with the editor. The published comparison
uses one author model and requires an edit when starting from scratch.

## Review experiments after 2.3.0

On the 51 Toolshed changes the candidate gave usable advice for 29/34 problems
(29 before checking, 28 after checking, 29 after grouping) and passed 18/19 clean
changes. The report about a pre-existing audit gap on a file move fell outside the
change. Median review time was 8 seconds, longest 16. Review cost $0.98 and grading
$0.18. The checker decided all 20 disputes correctly for $0.14.

On the same 60 family variants, stock 2.3.0 caught 37/45 and the candidate 36/45.
Four improved and five got worse. Each cleared 15/15 repairs and passed 9/15
whole families. Median review time was 8.38 and 8.46 seconds, 90th percentile
13.10 and 12.87. A replay of the release change took 22.7 and 24.9 seconds.
A synthetic edit to 100 retry delays took 3.0 and 2.8 seconds. One run of each
cannot establish a speedup.

A reader who did not know which run produced each of 11 unmatched reports
judged seven valid, three incomplete or wrong and one outside the change. One
answer removed an unused parameter but still hid active loan 201. We tightened
the loan answer key afterwards. The numbers above use the earlier key.

**Stability.** Five fresh reviews of each of 15 faults gave usable advice 63/75 times.
The last run in each family continued through five edits or reruns. All 15 identical
reruns reused their decisions. Twelve faults remained visible through an unrelated
edit and a partial fix. Eleven kept their number. Three histories lacked a usable
initial catch or a complete sequence, including an unfinished partial review.
All 15 fixes cleared and 13/15 regressions were caught. Median review time from
the final fresh run through clearance was 26.1 seconds across the 12 uninterrupted
histories. Two regressions use another caller. The rest restore the original fault.
These results use fresh runs for the three families whose partial edits or grading
changed during development.

The wording test passed both controls. The three service diagnostics found no
advantage for any message. See [what changed](../../.context/evidence.md#what-changed-after-230).

## Earlier measurements

Measured on December 23, 2026, with the models in [`src/reviewer.ts`](../cli/src/reviewer.ts). Versions 0.1 to 0.4 on this page are builds of
Tenet 2 from before its release, and not the first Tenet.

| | Tenet, 7 runs | One agent with every contract, 2 runs |
| --- | ---: | ---: |
| Planted problems found | 148 of 161 (92%) | 38 of 46 (83%) |
| Good changes that came back clean | 112 of 112 | 32 of 32 |
| Findings that look like false alarms | 2 | 0 |
| Time for one change, middle and longest | 7 s, 18 s | 9 s, 18 s |
| Cost of all 37 changes | $0.41 to $0.68 | $0.04 to $0.07 |

The one agent is Claude Haiku 5.5, the model Tenet uses for its reviewers, with the same change and tools, at medium effort. So splitting the
work and taking a second look finds half of what a single agent misses, and takes no longer.

Of the 13 that Tenet missed, 7 were `no-more-extensions` (see Known gaps), 2 were in `close-a-branch`, and 4 were found and then thrown out by
the checker. In two of those, a search had shown it a line of one table, and it took it for another. Searches now say which table or
function a line is in. The checker judged that claim, in four wordings, 32 times with each kind of search. It kept the claim in 19
before and in all 32 since, in the same time. The last four of the seven runs have the new search. They found 86 of 92.

Those seven runs are from before 0.4, when every finding had a checker of its own and a reason had one with other instructions.
Since 0.4 one checker does both, and takes all that a reviewer finds together. We compared the two on the same afternoon:

| | 0.3.0 | 0.4.0 |
| --- | ---: | ---: |
| Planted problems found | 43 of 46 | 64 of 69 |
| Good changes that came back clean | 32 of 32 | 48 of 48 |
| Findings that look like false alarms, for each run | 1 and 4 | 0, 1 and 2 |
| Disputes decided correctly | 40 of 40 | 60 of 60 |
| Time for a small change, middle and longest | 9 s, 19 s | 9 s, 19 s |
| 54 files, middle of 4 runs in turns | 14 s | 11 s |
| 122 files, middle of 4 runs in turns | 17.5 s | 17.4 s |
| Cost of all 37 changes | $0.57 and $0.60 | $0.48 to $0.65 |

The first of the three runs of 0.4.0 checked all findings of a contract together, however many reviewers it had. Asked twice about the
same 288 findings on the 122 files, one at a time, the old instructions let 138 and 141 stand and the new ones 136 both times.

All 20 disputes were decided correctly in each of three runs, in a middle time of 5 seconds. One answer had to be changed first. Tenet kept
refusing a reason that we had marked as true, because it said nothing about refunds, which the change treats the same way. It was right.

In 2.1.0 the parts of a contract got new names and a new order: Why, Bad, Good and Exceptions. One run over all 37 changes found 21 of 23
planted problems, all 16 good changes came back clean, one finding looks like a false alarm, and all 20 disputes were decided correctly.
A second run over the changes reserved for checking found 11 of 12. That is what the old names gave too.

Since then there are six more changes, each of which adds a contract: a wish, two rules on one page, an example that keeps the rule, a
pattern wider than the rule, and two good ones. They belong to `every-contract-can-be-broken`. The tables above are from the 37 changes before
that. One run over all 43 found 24 of 27 planted problems, all 18 good changes came back clean, and nothing looked like a false alarm. It took
8 seconds for the middle change and 15 for the longest, and cost $0.78 in all. In three runs over the six new ones, all four bad
contracts were caught and both good ones passed each time. The wording before that let the third one through in three runs of three, and
the rule now says in its own words that "Good" and "Bad" have to show what they claim.

The checker now also has to say what goes wrong because of a finding (see below). On December 24, on the same 37 changes, in turns:

| | 2.1.0, 3 runs | Now, 6 runs |
| --- | ---: | ---: |
| Planted problems found | 65 of 69 | 125 of 138 |
| Of those that a reviewer found, thrown out by the checker | 1 of 66 | 3 of 128 |
| Good changes that came back clean | 47 of 48 | 95 of 96 |
| Findings that look like false alarms, for each run | 3, 3 and 4 | 1, 1, 1, 1, 1 and 2 |
| Disputes decided correctly | 117 of 120 | 216 of 220 |
| Time for a small change, middle and longest | 10 s, 20 s | 10 s, 22 s |

What a reviewer finds varies from run to run, and this change does not touch reviewers. Two of the three that the checker threw out were
`cleaning-charge`. It is now told to work out for itself what follows, and since then that finding stood in 12 runs of 12. The first
wording also believed false reasons more often (131 of 140 disputes). Now it leaves "what goes wrong" aside when an author gives a reason. One run of the final wording over all
43 changes found 25 of 27 planted problems, all 18 good changes came back clean, and three findings look like false alarms.

Large changes take as long as before. Two of them, with 27 and 50 files, were reviewed three times by each version in turns, in 21 to 36 s
before and 23 to 33 s now. A question to the checker took 3.5 s in the middle with both.

The costs are Pi's own estimates from list prices, without the second copy of a question that was asked twice. The provider's bill for the
same hours was higher.

### On real changes

Merged pull requests from two private product repositories, with contracts written for the test. Tenet 0.1.1 and this version took turns, each
from an empty memory. The first number is the middle run, then come the fastest and the slowest:

| Change | 0.1.1 | Now | Cost |
| --- | ---: | ---: | --- |
| 3 files, 17 lines | 5 s (5 to 7) | 4 s (4 to 5) | $0.01 |
| 9 files, mostly deletions | 21 s (16 to 25) | 11 s (10 to 16) | $0.01 to $0.02 |
| 122 files, 4,470 lines added | 27 s (20 to 36) | 19 s (14 to 23) | $0.06 to $0.22 before, $0.27 to $0.59 now |
| 247 files, 23,686 lines added | 38 s (36 to 39) | 26 s (23 to 34) | $0.60 to $0.70 before, $0.74 to $1.94 now |

Some runs of the new version are from builds of the same day that differ from it in small ways.

On the 9 files there is a value that nothing reads any more. 0.1.1 found it in 13 runs of 13, and this version in 33 of 36. On the 122
files, both found a real permission bug every time. There this version also reports two to eight other problems, where 0.1.1 reported one or two,
because each reviewer has fewer lines to go through. With the contracts as they are worded now it reports two to four, among them a dialog
that was built twice, a field that nobody reads and a sentence that still names the old page.

A run on the 247 files sends about 500 requests of 150,000 tokens. Sending more of them at once did not help (see below), so that is where the
next gain has to come from: fewer requests, or smaller ones.

These times come from a data centre, on one day. The models were half as fast again in some hours as in others, so only runs that took
turns can be compared. A run on the 122 files sends about 100 MB, because every question holds the whole change, so it takes longer on a
slow connection.

### On real changes that had to be repaired

The changes above say little about real work, so we looked through six private repositories for changes that a later commit had to repair,
because they broke a written rule or one of the contracts Tenet starts with. We found 13, and picked 17 other changes of similar sizes that
looked fine to us. Each was reviewed three times, except the largest, which was reviewed once.

| | First wording | Wording since December 23 |
| --- | ---: | ---: |
| Runs that found the known problem | 30 of 37 | not measured |
| The same without the four largest changes | 21 of 27 | 8 of 9 |
| Runs of good changes with a false alarm | 2 of 64 | 0 of 16 |
| Time and cost of a good change, middle of runs that took turns | 10.6 s, $0.01 | 10.2 s, $0.01 |

- **One change we had picked as good was not.** Tenet said in every run that a test still described a route the change had removed. The
  author's next commit repaired that test.
- **Large changes are where the noise is.** On the changes with a problem, almost every finding was true. But of what
  `code-reads-as-expected` said, one in six was worth fixing and nearly half was a matter of taste.
- **What helped:** the contract now says that code already in the repository has to show the usual way, and that a missing comment alone
  breaks nothing. On six changes we had not used to find that wording, matters of taste fell from 0.92 to 0.17 for each run.
- **What it missed:** a second database index for the same columns, in seven runs of seven. The contract listed functions, types, helpers and
  dependencies, and reviewers read such a list as complete. With an index in the list it was found in one run of five, and in
  `ten-loans-a-month`, which has the same fault, in eight of eight instead of one of eight.

The faster version was checked on six of the changes with a problem, in turns with 0.1.1. It found the problem in 15 runs of 18, and 0.1.1 in 16.

One person's reading decided what was worth fixing, without knowing which wording had produced it.

### On a repository it had not seen

After 0.2.0 we tried it on a third private repository, in Rust, SQL and TypeScript. We wrote 14 contracts for it: the five that `tenet init` adds,
with a table of its modules, and nine taken from its own rules. Then we replayed 15 of its merged changes, twice each and the hardest two six
times.

| | |
| --- | --- |
| Time and cost of 14 changes, 1 to 40 files | 5 to 13 s, $0.00 to $0.17 |
| The largest change, 148 files, mostly deletions | 21 to 28 s, $0.20 to $0.50 |
| Changes that came back clean | 12 or 13 of 15 |
| All of its code at once, 165 files, three times | 40 to 46 s, $0.99 to $1.19 |
| Breaks of its own rules that we planted, one for each rule | 9 of 9 found, in one run each |

- **What it found was mostly true and small**: a check that was copied from another file, a parameter with one caller. Of what it said about the
  largest change, nearly half was a matter of taste. It said two things about the other 14: one is true, and one can be argued either way.
- **One finding mattered.** A check before a release compared the code with itself when the release was started by hand, so it could not fail.
  All three reviews of the whole code found it, and running the script showed it. In one of them the list
  was cut before it got there. So the coordinator now names the findings that would do harm, and they come first. It put this one first in six
  runs of six.
- **What it missed:** the setup for a feature that the largest change had replaced, in four runs of six. The authors removed it in their next
  change. And stored rows that a change keeps without saying until when, in six of six.

### False alarms on real changes

One private repository reviewed 24 of its changes with contracts of its own, and too much of what came back was a matter of taste. So we
took 363 findings that its reviewers had made, on the code as it was then, and asked checkers with different instructions about them again.
The agent that made this change decided from the code which ones were right. For the first third it had seen what the checkers said.

| | True findings that stood | False alarms that stood |
| --- | ---: | ---: |
| A third of them, used while tuning: 2.1.0 | 44 | 41 |
| The same: now | 44 | 29 |
| The rest, where the old and new checker did not agree: 2.1.0 | 8 | 27 |
| The same: now | 3 | 5 |

- **The rest was judged blind**, together with 40 findings that every checker had kept. Of those 40, 27 were true, 10 were false alarms and 3
  could be argued either way. So of everything that stood, about a third fewer false alarms are left, and about one true finding in 25 is lost.
- **What was lost** is mostly small: a parameter that nobody reads, a copy of a helper that the change did not make itself. Two matter more. One
  was a cleanup that is forgotten after a restart. The other was a doubt about who can use an approval, which nobody could prove.
- **Serious bugs stay, and one is less certain.** Of 25 reports of four such bugs, 2.1.0 kept 74 in 75 tries. With the final wording, nine of these
  reports stood in 25 of 27 tries. Both that fell were about a token that outlives its call, where the contract speaks of where a token is kept.
  An earlier wording lost that one in 4 tries of 9, because the finding was wrong about what follows. That is why the checker works it out itself.
- **It costs little.** The checker writes about 150 tokens for each question instead of 125.

The table is from the wording just before "work it out yourself" was added. With that, half of the first third came to 19 of 20 true findings and
15 of 21 false alarms, where the wording before it came to 20 and 15. In the first third, two findings also stood that 2.1.0 had thrown out. We
did not judge those.

### On itself

Tenet reviewed its own source 15 times while it was being written, and found 32 problems. Of these, 27 were fixed. One was a word that the
README now explains, and four were answered with a reason that it accepted. It refused a fifth reason and was right to.

Most were small: a stale comment, a message that did not say what to do next. These were not:

- It crashed on a file that it could not read.
- A step that failed could go unmentioned, in three ways.
- A reviewer that was corrected once could leave out an open problem, and nobody would hear of it.
- An accepted reason vanished from the text for the pull request when its file got one more line.

## What we tried and dropped

| Idea | What happened |
| --- | --- |
| One checker for a whole contract, after all of its reviewers | A third cheaper on 122 files, but 24 s and not 18, because it waits for the slowest reviewer and then has up to nine findings to go through |
| One reviewer for contracts that are close to each other | Found 97 of 110 (88%), no faster, a quarter cheaper |
| Two readers for each contract | Found nothing more |
| Showing a reviewer only the files its contract governs | Fine here. Missed the permission bug above in about 3 runs of 10 |
| Showing a quarter of a large change at a time | Missed the same bug in 5 runs of 11 |
| Asking every question twice from the start | A fifth faster, but found half as much: 1.6 problems a run and not 3.2, on one contract and 122 files, before the checker. The answer that comes first is often the one that found nothing |
| One round of lookups with 1,000 lines for each reviewer | Found 1.0 problems a run there, where three rounds found 3.8. With 300 lines it is 3.2 |
| Muse Ember 1.1 for small changes | Found 22 of 22, but took 17 s, and 5 of 16 good changes did not come back clean. With one round it takes 5 to 11 s on the 9 files, and finds the value that nothing reads in about half of the runs |
| Muse Ember 1.1 for small changes, in 0.3.0 | On low effort it found 22 of 23, like Haiku in the same hour, but 12 to 18 findings looked like false alarms, where Haiku had 2 or 3. It took 9 s and not 7, and cost more in all ($0.84 and $0.95, not $0.42 and $0.68), because each extra finding needs checking. On max effort it found the same 22 with 14 false alarms, in 15 s, and the longest took 87 s |
| Jev 1.14 as the checker | Answers in 0.15 s for $0.0001, but on 116 findings its probability could not tell the 23 that Sol throws out from the 93 it keeps. Below 0.5 it dropped 5 of the 23 and one of the 93. Only 14 findings reached 0.9, so few would skip the checker |
| Muse Ember 1.1, medium, for large changes | Slower in four runs of each, and found nothing more |
| DeepSeek V4.1 Flash, at its fastest host | Found 20 of 22, 13 of 16 good changes came back clean, and thought for up to 22,000 tokens |
| GPT-6 Luna, medium, at its fastest host | Found 21 of 22, but 13 of 16 good changes came back clean |
| GPT-6 Luna, low | Found 18 of 22 in 11 s |
| Haiku, medium, for large changes | Missed the permission bug in 4 runs of 5, and was no faster than Ember |
| Claude Sonnet 5.6 as the checker | Found 20 of 22, and cost half as much again |
| 96 or 128 questions at once, not 48 | No faster on 122 or 247 files, in runs that took turns |
| Searching the code in memory, not with git | No faster on the same two, although git needs ten times the work |
| Two rounds of lookups for the checker | A second slower, and it threw out true problems almost as often |
| Showing the checker the code around each finding and what calls it, before it asks | With the new instructions, 25 false alarms and not 29 stood on the tuning third, but five more true findings were lost. On the rest there was no difference. It took 70 lines of code |
| No lookups for the checker at all | Lost 11 of 45 true findings, and hardly any more false alarms went |
| Having the checker quote the line that decides it | It quoted the wrong line, and dropped the same true problems |
| Having a reviewer say for every leftover name what still needs it | Found one hard case in 6 runs of 12, where it is 9 of 12 without |
| Leaving out what code counted | On ten real changes, found the problem in 20 runs of 30 instead of 23, and `code-reads-as-expected` reported a third more, mostly matters of taste |
| Also listing definitions that look alike | Pointed at copies the reviewers find anyway, and missed the index above |
| Telling the checker that a wrong detail does not matter | Two wordings. Each kept a true claim every time, and let through 3 of 12 wrong ones, where the wording we have let through none |

## Known gaps

- `no-more-extensions` is easy to miss. A sentence in an email still offers what the change took away, and no name links the two.
- A file that only moved into the wrong module was reported in 5 of 14 runs while there was nothing to quote, and in 3 of 3 since.
- The checker sometimes drops a true claim because it is wrong about what would follow. `cleaning-charge` lost its finding that way in
  5 of 26 runs. It was not seen in 175 claims that it dropped on real changes. Since it works out for itself what follows, it kept that one in 12 of 12.
- What a change leaves behind is still missed about one time in ten, even when the reviewer is shown the name and the code around it.
- A grader compares explanations against the expected cause. An incomplete answer key can still miss a valid finding.
- When a change replaces a feature and leaves some of the old one, and no name links the two, that is usually missed too.
- Reviewers are not shown the commit message, so they call something unused when the author says that the next change needs it.
- Toolshed and the four services are small simulations. The public package runs use selected checks and a common Python image. They can miss regressions elsewhere in the project.
- Each number comes from a few runs. Between identical runs, Tenet found 21 and 22 of the 23.

## See where the time goes

    tenet serve

Every run is recorded, and this shows each reviewer, what it asked for, how long it waited and what it cost. To see Tenet's own code as a
flame graph, run `bun --cpu-prof workspaces/cli/src/cli.ts` and open the file it writes in
[Speedscope](https://www.speedscope.app).

## Run them

From the repository root, with a paid OpenRouter key, run one of these commands.

    export OPENROUTER_API_KEY=...
    bun run evals --set all                  # 51 changes and scripted reruns where available
    bun run evals --set hold                 # the changes reserved for checking
    bun run evals close-a-branch             # one change
    bun run evals --reasons                  # the disputes
    bun run evals --families --set all       # 60 fresh reviews
    bun run evals --repairs --set all        # 24 single-file pairs
    bun run evals --workflows                # 16 pairs with a fresh follow-up on each side
    bun workspaces/evals/src/calibrate.ts    # eight known answers for the grader
    bun run evals --set all --plain anthropic/claude-haiku-5.5@medium    # one agent with every contract

Use `--save workspaces/evals/results/run.json` to keep the evidence. Use `--at-once 4` to run up to
four cases at once. The default set is `tune`. A named case selects that case regardless of set.
Workflow cases are all for development. Pass their names in reverse order to swap which side goes first.
The regular run also rechecks a scripted fix when there is an open issue. That tests whether Tenet
clears the issue with its history intact. The paired editors supply their own fixes.

To try another model, add `--review` or `--check` with a model and an effort, for example `--review openai/gpt-6-luna@low`. Run them after
changing a prompt, a model or what a reviewer is shown, and update the numbers above.

A case is one file in [`cases`](cases): what the author says, the edits, and which contracts they break and why. Add one when Tenet gets a real change
wrong. Write it from scratch, because this folder must not hold code from a private repository.
