---
type: benchmark
title: Evidence
description: The measurements and studies behind Tenet's choices, and what is still a guess.
---

# Evidence

The [evaluation guide](evaluation.md) explains what each comparison can
tell us. External studies are linked where they informed a decision.

## Does an agent finish sooner with Tenet?

**Fewer detours after a pass.** In the [2.9.2 trials](../workspaces/evals/README.md#helping-the-author-finish)
Sol High verified 56 of 60 changes with Tenet and 57 unaided. Of the
56, 54 took one review and 52 were submitted on the turn after a correct
pass. Both authors used the new test guidance. The assisted author asked
to open contracts zero times across 444 calls. The reviewer still read
the full rules.

One historical [Markdown check](../workspaces/evals/README.md#checking-the-requests)
required a letter to disappear. Both authors kept it. Both passed the
replacement check on their saved submissions. In a fresh run, Tenet
missed a dropped letter and the assisted author timed out on correction.
Keep the recorded scores and distinguish a test disagreement from a
demonstrated bug.

**Review still costs time.** Tenet took longer on 50 of 56 shared
successes. The median gap was 7.6 seconds. Subtract each author's
measured wait for Tenet and the median gap falls to zero. That calculation
keeps every decision fixed. In this run every edit came with its test.
Look for work that could run during review without adding another turn.

**Check what the extra time bought.** Both authors passed the Boltons
checks for cancelling stops. Only the Tenet author preserved
an existing way to subtract a set of stops. We added that check for
future runs. On Rich, a reviewer wanted the wrong row order. The author
settled it with evidence and left the code alone.

On a [partly finished timer fix](../workspaces/evals/README.md#starting-with-the-same-diff),
the first review and tests passed, but 89.9 seconds still displayed as
1.48 minutes. The author improved precision and formatting and then
timed out during review five. A pass should let an agent finish. It
should never force submission or override a known failure.

**Previous comparison.** In the [2.9.1 trials](../workspaces/evals/README.md#sol-high-on-package-changes)
both Sol High authors verified 57 of 60 requests. Tenet finished 55 in
three reviews or fewer. It took longer on 45 of 56 shared successes.
No failed submission passed after one correction. On six in-progress
tasks, Tenet verified five and the unaided author four. The difference
came from an unaided timeout.

**Measure what reaches the model.** The editor repeated the entire
starter set and skill, including a rule for writing contracts on a Python
task. After we supplied titles instead, the author kept reopening the rules.
They occupied the same twelve slots as the source code.

Keep rule examples out of those slots. On four familiar requests the
average skill and contract text fell from 5,365 to 1,014 characters per
call. The author finished all four but still took longer on each. Source
excerpts averaged 35,965 characters. Before reducing the window again,
check whether it causes repeated reads.

**Check what happens after a pass.** With 2.9.1, 57 of 60 changes
cleared review and passed the independent checks used at the time.
Authors submitted 33 on the next turn. In 18 sessions a test the author
wrote failed alongside that pass. Those 18 took 1,143.4 of the 1,391.5 seconds
between a correct pass and submission.

All 18 tests also failed on the upstream fixes. Some asked for extra
behavior, like keeping the exact spacing around a SQL alias. Others
exposed real gaps. Isolate the failed call before deciding to edit.
We turned two questions from the wider replay into explicit follow-ups
about [copying sheet metadata](../workspaces/evals/incidents/boltons-outcomes.yaml)
and [padding signed amounts](../workspaces/evals/incidents/humanize-outcomes.yaml).

**Look past the score.** The Boltons author made five review runs. A
wrapper passed every preset test but raised `TypeError` on an optional
keyword-only argument. Tenet missed it on the first run and caught it
on the second. We reproduced it on both patches and verified the third
through fifth patches. The unaided submission already handled it.
Keep the stronger check. Count the catch separately from a win.

In the [Sol High pilot](../workspaces/evals/README.md#sol-high-pilot)
both authors finished 20 of 20 first requests twice. Tenet took one
review for 35 submissions and two for five. It was slower on 33 of 40,
and on 22 of 24 pairs through a compatible follow-up. The author
already started review with the first edit every time. Even subtracting
the measured wait leaves 28 slower. These are repeated tasks.

Check what the extra time bought. In Rich, both the unaided patch and
the upstream fix changed the error for an integer passed to `track` from
`ValueError` to `TypeError`. Tenet caught the change. The revised patch
passed two more upstream tests. Keep this as a separate compatibility
check. Requiring it in the original score would reject the reference fix.

The first editor kept only four excerpts. Authors kept reading the same
files until they ran out of turns. Keeping twelve excerpts and giving
both authors clearer editing instructions helped them finish. Preserve
both sets of scores. A better editor can benefit both sides.

In the earlier Haiku comparison on [60 upstream changes](../workspaces/evals/README.md#does-the-agent-finish-sooner-with-tenet),
the unaided author finished 56 and the Tenet author 55. Median time
was 32.0 seconds unaided and 51.4 with Tenet. On 25 tasks with a second
request, the Tenet author finished both changes 22 times against 20
unaided. That took a median 121.3 seconds against 71.2.

Tenet reviewed contracts in parallel. The author still waited 438
seconds across the 52 shared successes and used 54 more turns overall
on those tasks. Even subtracting just that wait leaves 33 of 52 slower.
This is a calculation on the recorded actions. An author getting an
instant answer could act differently.

On those same tasks the editor rejected 16 Tenet turns and four unaided
turns for mixing a question for the owner with another action. In 12 of
the Tenet turns and three unaided turns, the question field contained
only punctuation. The editor now lets authors omit unused actions and
asks for an explicit submission. A real question still goes to the owner.

Keep the [skill](../skills/tenet/SKILL.md) short. Check what the author
does after a pass and why a working patch gets another review. Keep the
cases where Tenet found gaps in the tests as controls.

## What made our own review take eight runs?

The first diff passed on run three. Further edits took another five
runs. Reviewers caught real problems, including two copies of the rule
for starting a follow-up. They also kept asking for more detail in the
[module map](../.contracts/every-file-has-a-home.md). The evals section
now names the decisions each module owns. A missing detail matters when
it sends someone to the wrong module for a specific edit.

We replayed six small changes three times each. Reviewers cleared seven
of nine harmless omissions and all three moves with an updated map.
They caught just two of six misleading entries. Adding more directions
about tracing calls caught two of six again and cleared only five of nine
omissions. We kept the shorter rule. Check both kinds of mistake before
changing it again.

## What does 2.9 improve?

The [focused comparisons](../workspaces/evals/README.md#shorter-reviews-and-repeated-replies)
support two changes to the report. An issue with 13 refusals took 1,485
characters instead of 16,247 when we showed each finding's latest decision.
The saved history still contains every reply. When the coordinator put a
finding in two groups, the report could lose the owner's choice. Tenet now
asks for a correction before it saves the groups.

Keep the 2.8 reviewer and checker. Neither version reliably caught a Click
default lost on an omitted argument. Both cleared all ten working controls
on the first review. These reused cases support a smaller report and a
visible disagreement. They leave the speed and repair questions open.

## Does testing alongside review save enough time?

In the 2.9 trial with parallel tests, the candidate finished 38 of
[60 new package tasks](../workspaces/evals/README.md#testing-during-review)
by review three, compared with 37 unaided
and 35 with 2.8. Only one win over unaided work clearly followed from
review. Both wins came from Rich. The candidate passed faulty code eight
times and 2.8 did so six times. Each let six faulty submissions through.

The next author finished 14 of 17 matched requests after the candidate
and 16 after 2.8. On 12 pairs, including both losses, the files were
identical. On the five different submissions both got five passes.
Those authors had identical tools for the next request. In the current
comparison each author keeps their own tools, even on identical files.

On working diffs with a test left to write, the median delay against
unaided work was 1.9 seconds. Across all 35 working diffs the median
was 2.3 seconds and the 90th percentile was 34.2. Separate the time
spent waiting for the first verdict from time spent acting on it. On
all 11 working diffs that took two reviews, the author edited between
them. Tenet prompted ten of those edits. Some fixed real gaps in the
checks. Judge the cost against the benefit of each edit. Track
[repeated arguments and conflicting advice](research/interruptions.md#when-does-another-reply-help)
separately.

## Which mistakes did the author miss?

In the [third comparison](../workspaces/evals/README.md#third-comparison-for-29),
five faulty first edits passed the author's own check. The unaided
authors submitted all five with the fault intact. Two assisted authors
fixed theirs. Only one of those repairs clearly followed from review.
In Marshmallow the author's test went through the same length validator
as the example. Tenet found another validator that called `len` on a
missing value. In Click the author found the fault after Tenet passed it.

This is a small retrospective group. Keep all starts in the comparison.
Use these cases to ask whether the first report explained a failure the
author would have missed. A complaint about something else earns no
credit for finding it.

## Did shorter feedback help?

On [54 saved diffs](../workspaces/evals/README.md#shorter-reports-on-real-diffs),
the full report shrank in 16 of the 19 cases where both versions objected.
The median “Done when” fell from 49 to 39 words. Each reviewer passed
four faulty drafts. Reviewing a working diff still took about as long.
Keep the [diagnostic guidance](research/diagnostics.md) and measure
[time to finish](research/interruptions.md#what-costs-time-on-a-working-diff)
before claiming a speedup. On 15 historical tasks the candidate and
unaided authors each finished 12. The candidate took longer on nine of
ten working drafts. On 53 workflow tasks all three arms finished 51.

Six rules written from older releases gave us a way to compare later
changes with and without a package rule. The general rule about callers
already caught all six deliberately partial repairs. On a Humanize fix,
the older rule objected to a rounding decision the maintainers had since
made explicit. Before adding a rule, try a change it alone should catch
and a nearby change the owner accepts.

**Check the opposite input.** A Click fix needed to distinguish an
explicit `None` from an omitted argument. The original checks covered
the first case. A replay exposed the second. With both checks the
candidate and unaided authors each finished four of six partial fixes.
Version 2.8 finished all six. Keep the two cases together.

## Does starting sooner make the third 2.9 candidate worth shipping?

**We held this build.** On [60 fresh requests](../workspaces/evals/README.md#third-comparison-for-29)
the candidate verified 40 by run three, 2.8 verified 41 and unaided authors
finished 45. With the full budget both versions finished 41. The candidate
verified seven repairs of 18 faulty drafts. Version 2.8 verified six and
unaided authors verified ten. The candidate passed faulty code 11 times,
up from five. The [same change](research/interruptions.md#can-one-implementation-give-two-different-answers)
can pass twice with a different fault each time.

**Use an earlier start when work remains.** The
[2.8 pilot](research/interruptions.md#did-starting-early-help) saved time
when the author was about to write a test. On the fresh batches, just four
authors had a ready change and a test left to write. The candidate slowed
30 of 33 working changes both it and the unaided author finished, by a
median of 10.7 seconds across the 33 pairs. The editor had its own
instructions, so this comparison does not measure agents reading the skill.

**Keep the example that would disprove the fix.** The
[Marshmallow repair](research/interruptions.md#which-check-changed-the-repair)
worked because the report identified two consumers of the same value.
In Click the author fixed the alias after a false pass. In sqlparse a
contradictory assertion stopped a working submission. Follow the evidence
from the first example to the final decision before crediting the reviewer.

## Did the second 2.9 candidate help on fresh work?

**We held this build.** In the [second comparison](../workspaces/evals/README.md#second-comparison-for-29)
the candidate verified 45 of 46 ordinary changes within three runs, tied
with 2.8. It verified 14 of 16 familiar package diffs, up from 12.
On 60 fresh requests, both versions verified 47 by run three. Given the
full session, 2.8 reached 49. The candidate stayed at 47. Unaided authors
finished 53. On 40 initially working diffs both authors verified, the
candidate slowed the author down 36 times. The median delay was 17.6 seconds.

**Find the first avoidable interruption.** Five of six losses against
unaided work ended with working files. Two authors used all their turns
before requesting a review. One ran out of turns after a reviewer
objected to an unreachable branch. Two stopped for a decision after a pass. Test
the next author action and the cost of waiting separately. Check
[which caller should use an apparent leftover](principles.md#what-does-the-author-need)
before asking the author to remove it. Preserve the original, harder
examples when changing advice.

## Did the 2.9 candidate converge?

**We held this build.** In the [matched comparison](../workspaces/evals/README.md#review-sessions-for-29)
the candidate finished 44 of 46 ordinary changes by run three and all
46 by the deadline. Both versions cleared about 92% of first working
repairs immediately. On 16 familiar package diffs, the candidate finished
11 by run three, 2.8 finished 12 and unaided authors finished 14 by the
deadline. Median times were 58, 53 and 19 seconds respectively.

**Find the next decision that cost time.** On two package diffs the
candidate cleared working code and the author still withheld it. One
author questioned a requirement after seeing a failure that also occurred
upstream. On Click, both versions missed a real failure during exit.
Before changing the reviewer again, check whether the author's test
expresses the request and whether the review covered the same case.
[Shorter reports and fewer requests](research/interruptions.md#what-happened-on-the-second-run)
alone tell us little about time to a verified submission.

## What changed in 2.8?

**Keep corrections in the report.** When a reply disproves part of a finding,
the checker can narrow its explanation and “Done when” under the same number.
All seven [saved replies](../workspaces/evals/README.md#what-changed-in-a-reply)
matched after reload. The checker narrowed the original Rich finding correctly
in two of three trials. Saving a judgment reliably cannot make it right.

**Convergence still needs work.** In the [release comparison](../workspaces/evals/README.md#review-sessions-in-28),
43 of 46 ordinary tasks finished by run three, compared with 45 for 2.7.
Both reached 45 by the deadline. Only 30 of 37 working repairs cleared
immediately, below our [target](evaluation.md#decide-what-to-keep). The
90th percentile rose from 63 to 72 seconds. On 16 familiar package diffs,
the counts by run three were 11 with the candidate and 12 with 2.7.
Unaided authors finished 14 by the deadline. We have no evidence of a
consistent speed or repair advantage. Study what caused the next edit
before changing the review process again.

## Can the author finish after the first repair?

**We kept 2.7 after this trial.** On [60 new package changes](../workspaces/evals/README.md#can-the-author-finish-the-repair)
the candidate verified 27 by run three, 2.7 verified 31 and unaided
authors verified 34. On the 47 actual diffs the counts were 27, 30
and 33. Median completion took 81, 66 and 65 seconds respectively.
On 46 ordinary changes the candidate needed five runs to reach 90%
verified. 2.7 needed two.

**Check the author's work before blaming the clock.** Of the seven
[losses](../workspaces/evals/README.md#where-the-seven-losses-came-from)
against unaided work, two submissions arrived late and four other
authors passed the behavior checks but never submitted. In one of
those four, the author reproduced a mismatch in pool reuse that the
checks missed. Opening reports contained a material false demand on
six of 47 diffs, compared with four for 2.7. We need to protect
working code without hiding a real fault alongside a bad claim.

**Keep the useful parts small.** A [partial correction](research/interruptions.md#which-change-helped)
removed a disproved requirement from the actual report in three
replays. The [editor's recovery step](research/interruptions.md#when-the-editor-loses-a-turn)
reduced consecutive cutoffs on saved turns. It helps every author.
Shorter reports alone failed to improve repairs. A
[more specific reminder](research/next-case.md) helped less often
than the existing question on one SQL change.

**Where to look next.** Linking the README helped on selected
[supported inputs](research/interruptions.md#which-inputs-count). It
cost time across complete workflows. Test whether a narrower statement
of the owner's requirement helps on a new project.
Use the same editor and timing in both versions. First check the
claim the author sees, then the first repair, then time to a verified
submission. Leave the workflow alone if the benefit disappears.

## Does earlier feedback help?

**We kept 2.7 after this trial.** In the [first-edit trial](../workspaces/evals/README.md#starting-at-the-first-edit)
the candidate and 2.7 each verified 39 of 60 changes by run three.
Unaided authors verified 45 in the same time budget. Twelve attempts
started without an edit. On the 48 actual diffs, the candidate verified
38 by run three, then two more. Unaided authors verified 45.

**One extra repair came too late.** Of nine initially broken drafts,
seven ended up working with the candidate, six with 2.7 and six unaided.
On a SQL cursor change the review found a caller the author's test missed.
The fix worked by run three and cleared on run four. On another SQL
change the author fixed a real problem with procedural `END CASE`,
broke two adjacent expressions and got a pass. Five working changes
never reached submission. The [session histories](../workspaces/evals/README.md#what-got-in-the-way)
show how a useful objection can still cost the author time.

**Protect the ordinary case.** On the 39 working drafts the candidate
verified 33. Unaided authors finished all 39. In a smaller repeat where
authors could choose their first action, the candidate took longer in
eight of nine matched successes. On [ordinary workflows](../workspaces/evals/README.md#ordinary-changes-and-migrations)
the candidate verified 42 of 46 changes by run three. Median completion
took 42 seconds versus 37 with 2.7 and 24 unaided.

**Keep the next experiment small.** Start with one unnecessary
interruption and a nearby real failure. Can the author check the
claim, fix all affected callers and finish in one batch? Count time
lost to bad evidence, repeated lookups and oversized edits. A
[narrower review](research/interruptions.md#what-we-tried) saved a few
seconds and missed real problems. Keep the owner's rules intact.

## What did a second candidate change?

**We kept 2.7 after this trial.** We tested what happens when the author
already has a [real patch](../workspaces/evals/README.md#starting-from-a-real-diff).
Across 60 tasks, 52 submissions were verified by run three with the
candidate and 55 with 2.7. Unaided authors verified 53 in the full session.
Of the 60 drafts, 59 already passed the behavior checks. All five paired
wins over unaided work came from finishing an already working change.
The one initially failing patch still failed in all three versions.
The [six losses](research/interruptions.md) included a regression caused
by the review and a four-run repair that beat the unaided author on time.

**A review has to protect working code.** When two functions remove
padding in the same way, they can still differ in how often they call
a predicate. On a short input, the candidate cleared a refactoring that
called it twice instead of once. In a different task the candidate
prompted a real repair to nested validation but kept the change open
over a design objection. [Both examples](../workspaces/evals/README.md#what-the-scores-miss)
matter when deciding whether the review helped.

On [46 familiar workflows](../workspaces/evals/README.md#familiar-workflows-and-controls)
the candidate verified 45 submissions within three runs, up from 44 with
2.7. All 46 succeeded unaided. Of 45 comparable follow-ups, 42 passed
after the candidate and 44 after each alternative. The candidate also
took longer. Keep the checks on the next change. They test whether a
design recommendation actually made the author's job easier.

**Where to focus.** Keep the review about a concrete promise in the
owner's contract. Let authors test the request independently and fix
related issues together. Before adding another reviewer or more saved
state, show which missed decision needs it. Measure natural repairs on
real changes that reached review before their authors finished testing.
Keep the full stream of submissions, including good first drafts.

## Did the changes after 2.7 earn a release?

**The first candidate also fell short.** On [60 new package tasks](../workspaces/evals/README.md#did-the-candidate-help-on-new-package-tasks),
29 candidate submissions were verified within three runs, compared with
34 for 2.7 and 39 unaided over the full session. By the end the candidate
reached 32. Both the candidate and unaided authors ended with 39 trees
that passed the behavior checks. Seven working trees still lacked a
verified submission with the candidate.

All authors had 18 turns, 300 seconds and a $1 spending limit after the
shared draft. A verified submission had to arrive on time and pass checks
for the request and existing behavior. Assisted authors also needed a
complete live Tenet pass on that exact tree. Each `tenet` or `tenet reply`
counted as one run, including interruptions and retries. We counted model
requests separately.

The clearest win was an assignment hook. The draft threw away the value
the hook yielded. The checker traced the wrong value to the write.
The author corrected it and finished within three runs. The clearest
warning was a Markdown change. The draft passed the checks. The author
responded to a concern about closing tags, broke another input and got
a pass on the broken version.

On [ordinary changes](../workspaces/evals/README.md#can-an-author-finish-in-three-runs),
44 of 46 finished within three runs. All 46 eventually passed. Unaided
authors also finished all 46 and took less time. The first report could
be right about a design rule and wrong about one consequence.

**Keep the standard for a finding high.** A better review must help the
author preserve behavior and finish the work. A pass can miss a regression.
A fourth run can protect a real caller. The [control cases](../workspaces/evals/README.md#what-the-tests-missed)
show both. Before another comparison, check that authors can use the tools
and that the tests distinguish the two outcomes. Keep old scores when
adding a new test. Treat every case used to improve the design as familiar.

## How quickly did authors finish with 2.7?

In the [2.7 comparison](../workspaces/evals/README.md#review-sessions-in-27),
45 of 46 ordinary changes reached a verified submission within three reviews.
The first working repair cleared in 35 of 38 cases, up from 29 with 2.6.
The 90th percentile of total session time fell from 70 seconds with 2.6
to 51 with the candidate. Authors finished all 46 changes with the
candidate and all 46 unaided. The unaided median was 20 seconds versus
35 with Tenet. These tasks were familiar.

On [60 upstream incidents](../workspaces/evals/README.md#what-happened-on-real-python-changes)
each assisted version verified 42 submissions versus 44 unaided. Three paired
wins and five losses against unaided work leave a wide interval around the
difference. Only seven inherited changes failed the behavior checks. Fourteen
drafts were empty and 39 already worked. Keep tests of partial repairs separate.

A passing SQL change broke when its author kept editing and assigned an
unsupported attribute. The later review missed the runtime error. A different
author asked four more times about the same faulty cache copy and got the same
pass. Once the whole change passes, spend any remaining verification effort
on the request and its closest counterexample.

An upstream fix can also miss a case. The [SQL block example](../workspaces/evals/README.md#what-the-development-cases-revealed)
passed the original tests in all three versions. Tenet 2.7 pointed out
that a parser could interpret the end of a `CASE` followed by `FOR UPDATE`
as a loop ending. Only its author fixed the swallowed command. We confirmed
that difference after reading the report, so the original score stands.

An interrupted review tried to settle a closed finding. An agent can now open
the reviewer in `tenet serve` to see why Tenet rejected the answer. Keep a
closed finding out of the list of decisions. If the problem comes back, link
the new evidence to its number.

## When does a clearer rule help?

In the [first reports](../workspaces/evals/README.md#what-the-first-report-caught)
on five known failures, the 2.7 reviewer explained 3 of 18 causes with the original
rules, 6 when a rule linked to the request and 12 when a rule required the
requested behavior for each caller. This comparison kept the reviewer count
fixed. Each draft appeared three times.

With the general requirement both versions still missed every example of
a suspended member's existing key. With an example of the key in the contract,
the candidate caught three of three. Both versions still struggle with cached
downloads after a role change. Test access with earlier state present.

When [an exception expired](../workspaces/evals/README.md#other-checks-in-27),
the reviewer sometimes applied the old number to a new caller. The checker
correctly left the review unfinished. A worked example helped the reviewer
distinguish the two operations and keep the number with the original caller.

## What did 2.6 miss?

The four faulty passes in 2.6 produced one objection in 24 reviewer assignments.
It concerned an allowed fallback. The checker dismissed it. No reviewer proposed
the actual problems. Authors fixed three on their own. One submitted a draft that
still let a suspended member use an existing link.

An audit of a separate, blocked repair exposed a gap in the tests. Warm a download
as an editor, then make the person a guest without adding any events. The export
hid an older event but the download still returned it. The cache key omitted the
membership change. Keep the original score and add this transition to later runs.

The five self-review calls on the 2.6 release took 110 seconds. All five findings
had evidence on the first tree. Four came later, including two cleanup requests
in a test double. Each repair cleared at the next check. Reusing passes by file
name would also hide genuine late discoveries. Keep the whole change in view.

## Can an author finish in two or three runs?

**Usually, on the small changes we tested.** In the [2.6 comparison](../workspaces/evals/README.md#review-sessions-in-26),
40 of 46 ordinary tasks reached a verified submission by the second run and 42
by the third. Version 2.5 reached 37 and 43. Working repairs cleared immediately
in 32 of 37 cases with 2.6 versus 29 with 2.5. All four ten-file migrations
finished by the second run with 2.6. They share one project.

The [targets](evaluation.md#decide-what-to-keep) separate these outcomes.
The candidate met the three-run goal but fell short on immediate clearance
and time saved. In the slowest tenth, ordinary sessions took about 68 seconds
versus 69. The candidate finished 43 ordinary tasks, 2.5 finished 44 and
unaided authors finished 46. Every matched follow-up passed. Only the new
set of 30 tasks was unseen among these ordinary changes.

The candidate passed four faulty drafts versus two with 2.5. Authors caught
three of the four before submitting. Check the request independently even
after a pass. In a [separate experiment](../workspaces/evals/README.md#what-a-missing-rule-costs)
a contract requiring the behavior in `REQUEST.md` prompted more objections to
dropped retries and skipped bookings. Both versions still missed a suspended
member's working download key in all five readings. Giving the rule a specific
example of the existing key that must stop working led both versions to catch it
five times out of five. On the reference fix the candidate also raised one
objection. Pair every new example with a nearby change that should pass.

The [package experiments](../workspaces/evals/README.md#other-checks-in-26)
still give mixed results. The next study should test changes that add a restriction
through one route while an unchanged route still bypasses it. Pair the failure
with an intentional exception and check what the author actually fixes.

## Why did one change need 14 runs?

The 2.5 release review covered 13 different trees, each with 72 to 77 changed
files. The reviewer itself changed during the work. Thirty new issue numbers
appeared after the third call. One number can group several findings. The
traces account for 6 minutes 44 seconds of the 24 minutes between starting
the first review and finishing the last.

- A reviewer wrote that an exception still applied but marked the issue fixed.
  Tenet forgot the reason. Two runs later the same objection came back with
  neither relevant file changed. An exception now has its own decision.
- In a different case, the author started giving an evaluation agent the whole
  report. The grader still counted only the first few diagnoses. That edit made
  an earlier objection valid again. A permanent dismissal would have hidden it.
- Reviewers supplied explanations for 94 of 156 proposals without a link to an
  earlier finding. The checker never saw those explanations. It now sees them
  alongside recent decisions and checks the evidence itself.
- In runs six through thirteen, 565 of 777 assignments had no edits to their own
  files or contract. Yet those assignments produced 16 of 17 newly upheld claims
  without links to previous findings. These are checker decisions. They would
  need independent review to count as real defects. Reusing reviews by file alone
  would have hidden them.

We replayed the nine recoverable trees from calls five through thirteen in
order. Each binary started with fresh history and received the same edits,
without the original author's replies. Version 2.5 produced 15 distinct issue
numbers. The 2.6 candidate produced eight. Neither cleared the final tree.
Provider throttling left six questions unfinished on the candidate's second
tree. Across the eight pairs where both reviews finished, 2.6 took 251 seconds
and $8.16 versus 223 seconds and $7.62. Fewer issues can also mean missed
problems. These forced edits cannot tell us when a real author would finish.

## Does 2.5 help the author finish?

**The results are mixed.** The [2.5 comparisons](../workspaces/evals/README.md#review-sessions-in-25)
measure a first review, a repair sequence, a complete session and the next task
separately. A more useful first finding can still cost the author an extra round.

- In paired changes with two faults, the 2.5 candidate caught the serious fault
  in 13 of 16 readings. Version 2.4 caught it in 10. Both passed 16 clean controls.
  The candidate caught both faults together in only seven readings.
- On 15 repair sequences, both versions passed 14 scripted fixes. The candidate
  kept the issue number in all ten histories that could be tracked. Five others
  lacked an initial catch or a complete sequence. A clean rerun alone says little
  about whether the advice helped an author make the fix.
- On 16 full CLI sessions the candidate finished 15, 2.4 finished 13 and
  unaided authors finished 16. The candidate let one faulty draft through
  versus five with 2.4. Both versions missed the suspended member. The
  candidate took 37 seconds at the median versus 31 and cost about twice
  as much per completion. Earlier runs tied or favored 2.4.
- In [30 new upstream incidents](../workspaces/evals/README.md#package-repairs),
  both reviewers finished with 18 successful submissions. Unaided authors
  finished 22. With incomplete patches the figures were 5, 4 and 7 for 2.5,
  2.4 and unaided authors. No general repair or speed gain is established.

Keep the distinction between an interrupted question and a changed assignment.
An interrupted question can resume. A changed assignment needs fresh evidence.
In the extension reminder, the problem moved from a removed operation to a mail
message during repair. A later exact restoration went green because the prior
claim was looked up only on its most recent path. The saved claim now follows
the finding number back to the original tree for a new checker decision.

The next experiment should separate an author who leaves a correct draft alone
from one forced to edit it. Count time spent answering weak findings, including
objections that ask the author to keep a limit the draft introduced by mistake.
Review a sample of clean passes too. Reducing interruptions by losing real
failures would make the command faster while hiding the cost from the author.

## What changed after 2.3.0?

On [36 held-out package incidents](../workspaces/evals/README.md#python-repair-results)
the unaided continuation passed 33, the Tenet 2.4.0 release candidate passed 32 and Tenet 2.3.0 passed 30.
Only one first author actually submitted a failing draft. Nine others ran out of
turns. Neither version reviewed the two empty drafts. Counting the candidate's
win on one of them as a repair by Tenet would be a mistake. Median time for the
review alone was 7.5 seconds in both versions. Keep the explicit file labels
because the reviewer needs to know when context is missing. A speed gain remains
unproven.

The [12 deliberately incomplete patches](../workspaces/evals/README.md#python-repair-results)
gave the authors a real problem to fix on every attempt. With Tenet the author
submitted eight verified repairs, compared with four unaided. At the turn limit
both sides had working code on eight tasks. Only two of the five wins unique
to the assisted side had a visible finding. Measure working code, submission
and the advice that reached the author separately before crediting a gain.

One [Markdown draft](../workspaces/evals/incidents/markdown.yaml) passed our checks but
broke headings, inline text and fenced code with an apostrophe in a class name. The
reviewer supplied a counterexample. It failed on the draft and passed on the parent,
upstream and assisted edit. The assisted author ran out of turns before submitting.
Record both facts. A working intermediate edit and a completed task answer different
questions. The new test protects this behavior on the next run.

The editor used in the [16 workflows](../workspaces/evals/README.md#workflows) now gets to see
the result of an edit or probe before calling the task done. In one run both authors passed all 16
tasks and all 16 follow-ups. The median time for the two tasks was 29.2 seconds unaided and
41.3 seconds with review. Keep these as regression checks. There was no room for a repair gain.

In the [diagnostic](../workspaces/evals/README.md#diagnose-a-miss), naming the unchanged
shipping manifest did not bring the problem to light. Quoting it helped the reviewer see
that a partial pick could send too much. The reviewer also found duplication in the
functionally correct control. All 15 author attempts passed, including the three with no
advice. That leaves the effect of more context or a different success message unresolved.

A [repeat review](../workspaces/evals/README.md#stability) answered a different question.
All 15 identical reruns reused their decisions. Fresh reviews caught 63 of 75 planted problems.
All 15 complete fixes cleared. The review caught 13 of 15 regressions. On the fee move
the problem stayed visible under a different number. Persistent history can stabilize
an answer even when independent reviews would disagree.

## Did Tenet help the author?

In the [Toolshed experiment](../workspaces/evals/README.md#repairs), two fresh authors
received the same task, files and contracts. One also saw Tenet's review. Each could edit one
named file in one response. Hidden checks required both a fix and preservation of the feature.

Each row below covers three faulty variants of one task, each run three times. The counts
include rechecking the saved edits after correcting the behavior checks.

| Task | Repaired unaided | Repaired with Tenet |
| --- | ---: | ---: |
| [Stable branch order](../workspaces/evals/cases/branch-order.yaml) | 0/9 | 8/9 |
| [Booking cancellation](../workspaces/evals/cases/delete-cancelled-bookings.yaml) | 9/9 | 8/9 |
| [Obsolete reminder](../workspaces/evals/cases/no-more-extensions.yaml) | 9/9 | 7/9 |
| [Fee example](../workspaces/evals/cases/example-for-deposits.yaml) | 9/9 | 9/9 |
| [Calendar example](../workspaces/evals/cases/example-that-is-fine.yaml) | 9/9 | 9/9 |
| [Mail option](../workspaces/evals/cases/unused-mail-choice.yaml) | 9/9 | 9/9 |
| **All faulty pairs** | **45/54** | **50/54** |

**All eight wins unique to Tenet came from one task.** Stable ordering worked, but nobody
needed the new reverse option. Tenet pointed to the caller and explained how to keep the
tie-breaker. On the other five tasks the unaided author succeeded every time.

All three wins unique to the unaided author involved assisted edits that failed to apply.
Keep them in the count. The failures warrant a closer look at how the author submits changes
before drawing conclusions about the advice.

Across 18 pairs with correct drafts, the unaided author made nine edits and the assisted author made seven.
No applied edit failed the feature checks. One additional assisted edit could not be applied.
The examples and checks evolved together, so use [fresh tasks](research/repair.md) to test
whether the gain extends beyond branch ordering.

## What happened on the next change?

In [two runs of the same 16 workflows](../workspaces/evals/README.md#two-runs-on-december-24)
with Tenet 2.3.0, only the first author on the assisted side saw a review. The
second run reversed which side went first.

| Result | Unaided | Tenet on the draft |
| --- | ---: | ---: |
| First change passed | 32/32 | 30/32 |
| Both changes passed | 31/32 | 30/32 |
| Follow-up passed where both first changes passed | 29/30 | 30/30 |
| Median time for both changes | 15.7 s | 25.5 s |

Three pairs ended differently.

- **Only with Tenet.** A fresh author on the unaided code applied a studio freeze to
  studio-owned links but left member-owned links active.
- **Only without Tenet.** In the other run, Tenet left the suspension draft unchallenged.
  The assisted author left downloads available to suspended members.
- **Only without Tenet.** Tenet correctly identified the wrong quantity in a stocktake.
  The first edit read a variable before initialization. Two more edits failed to match
  the file. The last response was malformed. The next author recovered, but the first
  change still failed.

Every first change passed unaided, leaving no room to measure a gain in initial
repairs. Keep these cases as regression tests. Use [fresh incidents](evaluation.md#make-the-hard-cases-fair)
to measure whether a change helps more broadly.

## What the saved runs revealed

**A successful experiment came too late to use.** The two runs included 128 author
sessions, counting both sides and both tasks. Authors requested 48 experiments on
their code. All 39 that returned a result ran on the author's final turn. The
[2.3.0 runner](https://github.com/macromackie/tenet/blob/v2.3.0/workspaces/evals/src/workflows/run.ts)
accepted an experiment and a final answer together. A successful result never
reached another turn where the author could act on it.

**The same three faulty drafts drew no findings in either run.** Two involved studio
permissions and one involved partial shipments. [Check what each rule required](research/evidence.md#check-the-rule-first)
before attributing a miss to the reviewer. The checker had nothing to judge in those six reviews.
Across all 32 reviews, the checker kept 44 of 45 findings. The coordinator combined
them into 24 visible issues. Those counts alone cannot tell us which were correct.

## Where did the time go?

Across the 72 [single-file pairs](#did-tenet-help-the-author), including the 18 clean
pairs, unaided editing averaged **5.9 seconds**.
The assisted path averaged **13.0 seconds**, with 8.2 spent reviewing and 4.8 editing.
The runner added those two times. It did not measure a full development cycle with tests,
replies or work running in parallel. [The runner](../workspaces/evals/src/repair.ts)
records the time and cost of each attempt.

The median review in the 32 workflow pairs took 9.8 seconds. Separately, two
[51-change runs](../workspaces/evals/README.md#results) and the
[60 family variants](../workspaces/evals/README.md#families) show where to investigate.
The table counts surviving findings before the coordinator combines them into issues.

| Findings remaining | Reviews | Median review time |
| --- | ---: | ---: |
| None | 62 | 5.0 s |
| One | 65 | 8.3 s |
| Two or more | 35 | 13.0 s |

The groups contain different changes. Subtracting their medians would overstate what we
know about the cost of any one stage. Use [traces](design.md#watching-a-run) to find what
actually delayed a result, then compare the same changes with one difference at a time.

The 12 reviews while preparing Tenet 2.3.0 took 214 seconds in total. Of 461 reviewer
assignments, 273 used their lookup round only to read assigned files. Some may have
needed context missing from the initial question. In nine reviews, a reviewer or checker for the plain-language
contract finished last before grouping. These were 12 different snapshots. They show
the time spent reviewing successive edits. To [measure consistency](research/evidence.md#repeat-the-review),
start from identical inputs.

While preparing 2.4.0, ten self-reviews of ten successive trees took 284 seconds
combined. A late review spotted a type parameter left behind after a refactor.
Another proposed including a raw provider error in a report. That one received
a reason explaining which information the report deliberately omits. Count time
to resolve the whole change as well as how fast the first review returns.

## Did the review improve?

With the same [grading instructions](../workspaces/evals/README.md#reading-a-result), the
previous version gave usable advice for 22 of 29 problems. The revised version caught 27 and
24 in two runs on those problems. Both revised runs passed all 19 clean changes.
The [starter contracts](../workspaces/evals/README.md#starter-contracts) tied at 25 of 30
when each was tested separately. That comparison gives little reason to credit the gain to
wording alone. Check the [grader](research/grading.md) before attributing a miss to a reviewer.

## The first Tenet

- **Reviews often did not finish.** In 57 merged pull requests across two product repositories, 49 landed with an incomplete
  review. Hence the short questions, the time limit and resuming.
- **It grew as it was corrected.** It restarted at 26,810 lines and held 71,644 a week later. That history informs [what belongs in Tenet](principles.md#what-belongs-in-tenet).
- **Authors usually merged their own work.** In 74 of 75 sampled pull requests the author also merged the change.
  Include accepted reasons in the review summary so another reader can see what the author decided.

## Reviewing with models

- Short, bounded reviews with files chosen by code beat a free-roaming agent on precision, 33.9% to 7.2%, and took 83 seconds
  instead of 13 minutes, but found fewer problems
  ([OpenCodeReview](https://github.com/alibaba/open-code-review)).
- No model found more than 58% of known bugs in 30 pull requests in one pass
  ([Kodus](https://codereviewbench.com/leaderboard), read December 22, 2026). A second run is therefore a real chance of a
  false green, which is why findings are remembered.
- Judges changed their verdict in 62 to 91% of cases against someone who kept adapting the argument, mostly wrongly
  ([Jagged Judges](https://arxiv.org/abs/2608.12645)). The same reply did less harm when a judge saw both sides at once in a new
  conversation ([Kim and Khashabi](https://arxiv.org/abs/2509.16533)). Hence a coordinator to talk to, and a fresh checker to decide.
- **A reviewer needs the whole change.** Measured: a real permission bug in a change of 122 files was found in 11 of 11 runs when every
  reviewer saw all of it, and in 6 of 11 when each saw a quarter.
- **Counting what is left over helps.** Measured: a value that nothing read any more was found in 3 of 9 runs, and in 7 of 7 once the reviewer was
  shown the names the change had stopped using.
- **A contract's list is read as complete.** Measured: a second index for the same columns was found in 1 of 8 runs when the contract said to look
  for "a function, type, helper or dependency", and in 8 of 8 when the list named an index.
- **Reviewers ask for comments when nothing else is wrong.** Measured: of 82 findings on real changes that asked for a comment, 62% were a matter
  of taste. Of the 38 others, 34% were. The good ones named other code that did the same thing the usual way, and now the contract
  asks for that.
- **A checker that has to name the failure lets fewer false alarms through.** Measured on 363 findings that reviewers had made on real
  changes to one private repository: about a third fewer false alarms stood, and about one true finding in 25 was lost. Reports of four
  serious bugs in the same changes stood in 25 of 27 tries, and in 74 of 75 before. Showing the checker more code first changed little. The numbers are in the [evals](../workspaces/evals/README.md).

## Contracts that work

- **A missing rule is missed by everyone.** Measured: a change to a private repository lost people's unsaved work in two places. The contracts it
  had found neither in 3 reviews. One new contract, about 30 lines long, found both in 3 of 3. It also said 3 to 5 things about eight other changes,
  and most of those look worth fixing.
- **A vague contract can look as if it works.** Measured on Toolshed: "Things are closed properly" found the problem it was written for in 3
  reviews of 3, as the finished rule did, because its example showed that very problem. The contract about contracts called it vague and
  said what to name. So one number is not enough, and a contract is reviewed as well as tried.
- **Contracts can be reviewed like code.** Measured: of four bad contracts written for the evals, it caught all four in each of three runs, and both good
  ones passed. On the 30 contracts of a private repository it reported 7 problems in 28 seconds. Two were clearly right, because `applies` left out
  files where the rule can be broken, and one was wrong. In our own it found one that held two rules, which are now two contracts.
- **Examples can say the wrong thing.** Measured: a small model that was not told which examples were bad read those of 46 contracts for $0.016 in
  all. It found the one we had made wrong on purpose, one that its own contract allowed under "Exceptions", and one of ours that did not
  follow from the rule.

## Moving toward the best design

- Quality advice in a prompt gave a better start and the same decay
  ([SlopCodeBench](https://arxiv.org/abs/2603.24755)). Naming the problem after every edit nearly removed it
  ([follow-up study](https://arxiv.org/abs/2611.23817)).
- Rules kept beside the code were followed far more often than the same rules in a central document
  ([study](https://arxiv.org/abs/2607.02389)). Hence nested `.contracts/`.

## Perplexity

- **It carries signal, and not a lot.** Measured: we trained the model on a repository just before each change, scored every
  added line, and checked whether the line still existed at the end of the week. Only lines that appeared once were counted,
  so that a common line could not look like a survivor.

  | Repository | Added lines | Rewritten, least surprising tenth | Rewritten, most surprising tenth | Same change, same length (0.5 is chance) |
  | --- | ---: | ---: | ---: | ---: |
  | A | 21,280 | 8% | 23% | 0.59 |
  | B | 8,025 | 2% | 8% | 0.56 |
  | C | 23,325 | 5% | 8% | 0.52 |
  | first Tenet | 16,354 | 13% | 14% | 0.51 |

  Use surprising code as a reason to look closer. A finding still needs evidence of a broken contract.
- **Showing reviewers the surprising lines makes them quieter.** Measured in 24 runs on eight real changes: with the list they reported 3.5 problems
  for each run, without it 4.8. What was worth fixing stayed about the same, 0.6 and 0.7. The lines themselves did not lead anywhere: none of the
  11 different problems on a listed line was worth fixing.
- **It cannot tell a good finding from a bad one.** Measured: the perplexity of the quoted line separated findings worth fixing from matters of
  taste no better than chance (0.45, where 0.5 is chance). It did predict which lines reviewers quote (0.69). So it belongs in the question,
  and not in the decision.
- Buggy lines are more surprising to this kind of model ([Ray and others](https://arxiv.org/abs/1506.01159)), and models
  handle surprising code worse once length is held equal ([ICML 2026](https://arxiv.org/abs/2602.07882)).
- **The average rewards pasting.** Measured: a second copy of a 7,969-line folder improved a naive score by 11%. Hence copies
  are taken out and counted separately.

## Still a guess

- The [evals](../workspaces/evals/README.md) include public Python packages alongside
  Toolshed and simulated services. They test selected behaviors in isolation. How well these results
  transfer to larger applications, other languages or full project test suites remains open.
- No study we found shows that lower perplexity, or a smaller codebase, makes later agent work more correct.
- Whether agents run Tenet unasked, and whether a codebase gets easier to work in after months of it, can only be seen in use.
