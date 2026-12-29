---
type: benchmark
title: When did the review cost the author time?
description: How to tell whether the cost came from the rule, the report, the author or waiting for a model.
generated: { by: codex/gpt-6, at: "2026-12-29T07:12:00Z" }
sources:
  - id: blood
    resource: https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/README.md
  - id: git
    resource: https://git-scm.com/docs/git-grep
  - id: roblox
    resource: https://arxiv.org/pdf/2612.17494
  - id: stopping
    resource: https://arxiv.org/html/2611.22901v1
  - id: routing
    resource: https://openrouter.ai/docs/guides/routing/provider-selection
---

# When did the review cost the author time?

## Can both findings be right?

The [sqlparse control](../../workspaces/evals/README.md#development-cases)
took 11 reviews. The author kept adding and removing two lexer changes
together. The first seven reviews alternated between the same two patches.
Both passed the benchmark. Replaying the two reports exposed different
failures.

| Input | What to check |
| --- | --- |
| `SELECT CASE WHEN 1=1 THEN 1 ELSE 0 END FOR XML PATH('');` | The parser still groups the `CASE`. Combining `END FOR` hid the closing `END`. |
| `CREATE PROCEDURE p() BEGIN CASE WHEN 1=1 THEN SELECT 1; END CASE; END; SELECT 2;` | Splitting returns `SELECT 2;` separately. Removing both changes left the new `END CASE` handler unreachable. |

The original code already swallowed the second command. The unreachable
handler was new. On run nine Tenet passed the patch and the author's own
test caught the problem. Before undoing a fix, run both examples against
the same edit. If each version passes only one, keep both checks for the
next attempt. Handling the two endings separately let a trial patch pass
both examples.

## When does another reply help?

On a [saved Rich diff](../../workspaces/evals/README.md#testing-during-review)
the author argued 11 more times after Tenet had answered the objection.
The tree stayed the same. Rephrasing the argument cost 72 seconds of review
and produced no fix. The author's test split a layout. The failing case was
a dashboard yielding two widgets. Check which layer receives the height
before arguing that the widgets should inherit it.

In a catalog workflow the opposite happened. The coordinator recognized
that two reviewers wanted different labels for the same empty translation.
It put some findings in two groups. The first group consumed the shared
findings and hid the conflict. The author broke and restored the same
working tree twice before a reply settled it. Test that the visible report
preserves the disagreement and asks the owner to decide. Reading only
the coordinator's proposed groups misses the problem.

The two cases call for different responses. In Rich, test the failing
operation before answering again. In Catalog, keep the working change
and ask which result the owner wants. Forcing a pass after a fixed
number of runs would hide both failures.

Check the editor too. In 97 follow-ups it suggested rerunning a test
before the author had written one. The editor rejected 452 turns.
Offering the shortcut only when a script existed removed those rejections
on the [same inputs](../../workspaces/evals/README.md#shorter-reviews-and-repeated-replies).

## Did a different patch cause the loss?

On the same [60 package tasks](../../workspaces/evals/README.md#testing-during-review),
the three authors handed off 51 follow-ups but only 25 distinct inputs.
Both apparent losses to 2.8 started from identical files. The next author
had the same tools in that trial. In the [current comparison](../evaluation.md#check-the-whole-design)
only one author gets Tenet. Run both even when the files match. A difference
on identical files tells us nothing about which design was easier to change.

## What costs time on a working diff?

On ten [working package changes](../../workspaces/evals/README.md#shorter-reports-on-real-diffs),
the candidate took longer on nine. Waiting accounted for 90 of the 110
extra seconds. Seven authors had already written and passed a check in
the same turn as the edit. They spent 70 seconds waiting before their
next turn. On six changes both authors submitted at the first opportunity.
A shorter report could do little here.

**Leave the planned check for the next turn.** We tried the released
2.8 binary on both sides of a timing test. Of 15 fresh starts on the
same requests, six working drafts had a check left to write. Run it
first, then start review, and the author waited a median of 12.1 seconds.
Run the check alongside review and the wait fell to 1.4 seconds. Four
of six finished sooner than with the serial schedule. Only two finished
sooner than unaided work. The median paired delay against unaided was
2.8 seconds and the worst was 31.3. All three authors finished all six.
The authors wrote their own checks, so the exact work can differ.

In the [third 2.9 comparison](../../workspaces/evals/README.md#third-comparison-for-29),
2.8 and the unaided author both finished 33 initially working changes.
Review took longer on 28 pairs. The median difference was 9.4 seconds.
Of 557 added seconds, 365 were spent waiting, including 244 before the
author's first turn. Six changes that needed a second review accounted for
299 of the 557 seconds. Some had real problems outside the saved checks.

**Keep the test for callers.** It finished last on 14 of the other 27
changes, but it was the only rule to flag three of ten faulty first
reviews. Look for useful work the author still has to do during review.
After a complete pass, reuse checks that still apply. Requiring an extra
test or a second green review adds time even if the model answers instantly.

## Would an instant review have been enough?

In the [second 2.9 comparison](../../workspaces/evals/README.md#second-comparison-for-29),
both the unaided author and the candidate finished 40 initially working
diffs. The candidate took longer on 36. Of 1,196 extra seconds across
those pairs, only 456 were time spent waiting for Tenet. Subtract every
wait and hold the authors' actions fixed. The candidate still took longer
on 33, with a median delay of 9.6 seconds. This estimates the cost of the
remaining work. An earlier answer could change what the author does.

**Start when the batch is ready.** On 22 of the 40, the unaided author
submitted immediately. The assisted author was slower every time. A
probe ran alongside 46 of 51 reviews, but the median overlap was just
0.4 seconds. Start before writing a remaining check. When the author
already has the answer, asking for another test just to fill the wait
adds work.

**Look past the pass.** Nine sessions with more than one review accounted
for 762 extra seconds. Of 340 extra seconds after the last pass, 235
followed a failed probe. Compare a disputed expectation on the same input
before the edit. A failure on both versions can still be the very bug the
author was asked to fix. And five faulty passes had green author checks.
A pass ends review, while the request still determines when to submit.

## Did starting early help?

We tried two ways to start the same 2.8 reviewer on 12 familiar package
requests. Each author inherited the same first edit. In one arm the author
chose a later turn to request review. In the other, a ready batch could
start review alongside a test. All three arms, including unaided, finished
all 12 by run three or the unaided deadline.

Only seven drafts actually started early. The other five already had a
failing check. On those seven, median exposed wait on the first review
fell from 7.2 to 0.7 seconds. Six finished faster than with a later start.
The median paired saving was 6.3 seconds. Just two beat unaided work.

**Do not require a test to fill the wait.** The drafting author had
already supplied a script on all 12. In this pilot the early and unaided
authors had to write another test on those seven. The late author did
not. This comparison changes both the timing and the work. In the
[next trial](../../workspaces/evals/README.md#third-comparison-for-29),
all three could reuse a supplied test.

**Keep the original example on recheck.** The first Markdown report
asked for literal `<!slot footer>` inside a container with `markdown="1"`.
The second review passed an edit that still escaped it. The author's
own test exposed that exact failure. The repair passed on the third run.
Check who found the failure before crediting the reviewer for a win.

## Which check changed the repair?

Four examples from the [third comparison](../../workspaces/evals/README.md#third-comparison-for-29)
show why verified submissions and useful advice need separate counts.

- **Marshmallow.** Built-in and custom checks both needed `len(missing)`
  to give zero. Catching every `TypeError` in one validator hid unrelated
  errors and left a direct call broken. The unaided author's custom test
  delegated back to that validator. The candidate's first report named
  both failures. The author fixed the shared value and finished in two
  runs. The 2.8 reports split the work over three runs.
- **Click.** When exporting a command under an alias, the real name still
  determines the environment prefix. The candidate passed a broken edit.
  The author tried an alias, checked for `APP_REAL` and fixed the change.
  Count the submission. Credit the author with the diagnosis.
- **Attrs.** After four reviews the constructor fix passed the saved checks.
  The author then asked whether a namespace should override an already
  resolved type. On the original version the script stopped on a different
  error before reaching that assertion. The author asked for a decision.
  Run a disputed assertion on its own. First ask whether the request even
  requires the stronger behavior.

- **sqlparse.** A test required `"hi" not in out` after removing a
  `/* hi */` comment. The same test required the variable `@highest`
  to survive. The original crashed before reaching that assertion.
  The author escalated a spacing question even though the earlier
  round-trip assertion had passed. Check the line that failed. A string
  search for the comment text also matches the required variable.

A separate replay of an interrupted Click exit took four reviews and
still failed. The first report required preserving status through both
printing and exit. The next report narrowed the concern to printing.
The author tested interrupted writes. The final review passed code that
still leaked an interrupt during exit. When two operations can fail
independently, check both on the repair, even if they share one issue.

## Can one implementation give two different answers?

Yes. Review the [cached method](../../workspaces/evals/incidents/cachetools-finish.yaml)
through the class and through a mock instance. On the class, inspection
of `Client.lookup` must still show `(self, name)`. A mock instance must
accept `lookup("ink")` with no extra argument.

The first review protected class inspection. The second passed a change
that still required an extra argument on the mock. Reviews three and four
treated a shared implementation as a reason to remove the receiver from
both signatures. Review five restored the distinction. Review six passed
a change that broke the mock again. The author's check caught it, and the
author stopped for a decision after 270 seconds.

The design rule tells us where the decision belongs. It doesn't say the
two callers need the same answer. Recheck both public calls on the same
version before declaring the repair complete. A successful script can
also prove too little. One earlier probe contained only a string literal.

## Did the authors test the same thing?

In the [first 2.9 trial](../../workspaces/evals/README.md#what-happened-on-the-package-diffs)
the three authors wrote different opening tests before seeing any findings.
Pass or failure differed on five of 16 diffs, including all three losses
against unaided work. Replaying all nine scripts on those three drafts
reproduced their results. Keep the scores. Trace the first disagreement.

| Change | What to try |
| --- | --- |
| Click | Interrupt a running command, then interrupt the newline written in response. Separately interrupt an explicit exit with status 12. Two saved repairs protected different parts of this sequence. |
| Rich | Place a blank line between two bold words and reset the style afterwards. Check the characters that carry bold. Removing just the expectation of a span on the blank line let the rest of the author's test pass, with no source edit. |
| Markdown | Put an attribute inside a code span. The unaided result lost the literal text. The assisted repair kept it, but a different test of adjacent text still failed on both that repair and the upstream fix. The request determines whether that matters. |

**Check the control too.** Both reviewers objected to a Click repair
that passed the recorded tests. Raise `BrokenPipeError` with `errno.EPIPE`
in the command. Interrupt the first `sys.exit` call with `KeyboardInterrupt`
or `EOFError`. The tested repair leaked the interrupt, while the upstream
fix still exited with status 1. Keep this extra check separate from the
original score. A passing example can hide a different real defect.

On the familiar Click draft the candidate took four runs. Run two
protected exits after an abort and a usage error. Run three objected
that every caller of the new helper supplied a message, so the option
to omit it was unused. The next edit removed that option. The author
got a pass, but the command's normal exit and an explicit exit of 12
still bypassed the helper. Interrupting either still escaped. Check
which callers should use a new operation before ruling out a use for it.

## What justifies a reversal?

**Compare the same input before editing again.** In a development run,
the catalog author switched between showing a blank name and showing
the original name. Two contracts read the same request differently.
The author returned to the same faulty tree three times and took nine
reviews to finish. In the next comparison the author explained why a
blank name kept the item available. One interrupted reply and its retry
settled the issue without undoing the fix. This supports the advice to
[reply with the observed result](../flows.md#when-to-pause). These two
sessions cannot establish a speed advantage.

**Test a late objection in both histories.** When Tenet reviewed its own
changes, one late finding exposed a real gap. Naming the retry owner alone
could close a finding without showing that the queue received the failure.
Two later objections mistook a fingerprint input for instructions sent to
the author and different message formats for a second implementation.
One reply settled both without an edit. The base had advanced, removing
the recent edit summary. To isolate that effect, keep the final files and
earlier dismissal fixed and vary only whether the base moves.

In one such replay the candidate caught conflicting instructions sent
to the author with both bases. The 2.8 reviewer caught them only on a
stable base. Both left the fingerprint and corrected instructions alone.
Both missed the ambiguous closure guidance. In an earlier trial both
caught the conflicting instructions only after the base moved. Do not
attribute the difference to the base from one reading per case.

**Check the reason as well as the number.** In two
[retry histories](../../workspaces/evals/README.md#when-a-reason-stops-applying)
the owner allowed a retry while password reset was the sole caller.
Once a worker started using the same function, both candidate runs
failed to supply usable evidence for finding 1. One also stalled after
the old code returned. Tenet withheld a pass in all three cases. The
2.8 control completed all 16 steps. Fresh reviews found both breaches.
Test how to explain a changed premise alongside the link to the earlier
finding. Keep the requirement for evidence.

## What happened on the second run?

**Count the time the author actually waited.** In the 2.8 release sessions
on 46 ordinary workflows, opening reviews cost 252 seconds of waiting.
Rechecks cost 478, including 389 on run two. Across the 42 tasks both
authors verified, assisted work took 641 extra seconds. Waiting accounted
for 635. The same subtraction still left 20 slower assisted attempts.
Faster reviews can also change what the author does, so this calculation
cannot predict the gain.

**Fewer requests can still cost time.** We replayed ten ordinary diffs
and their first rechecks, giving both binaries the same history on the
recheck. Removing the second request when a host was slow cut calls from
387 to 340. Combined review time fell on two pairs. On the eight pairs
with matching verdicts the median paired difference was 1.4 seconds slower.
One recheck with the original policy was unfinished. These are command
times on fixed edits. Keep the original policy until a change helps
authors finish sooner.

**Ask for one example per distinct behavior.** We replayed six opening
diffs. Asking for every distinct input grew the reports from 7,155
characters with 2.8 to 11,258. A single pricing rule produced several
equivalent shopping carts. With one example per behavior, a fresh
comparison gave 8,274 characters with 2.8 and 6,920 with the candidate.
Check the author's next edit before crediting a shorter report.

**Keep the evidence available.** We tried removing lookup tools from
Haiku's final request. On the opening and subsequent reviews of the
fixed edits and the alias control, Haiku still asked for lookups on
8 of 89 second turns. The 2.8 control did so on 9 of 78.
The share of input tokens served from cache fell from 69% to 41%.
We dropped the change.

**Separate a stale result from a stale script.** In the first editor
trial, the assisted Rich author reran the same passing test 17 times
without editing. The unaided author of the streaming export change did it 15 times. Both ran out
of turns on working code. A script can be worth reusing after a change.
If its result still applies, show it and let the author finish or check
something else.

## Which change helped?

We used cases from the [first-edit trial](../../workspaces/evals/README.md#what-got-in-the-way)
to isolate three decisions. These are development experiments. A different
answer can reflect variation between fresh readings.

**Correct the request the author sees.** On the saved Rich tree, a report
asked the author to change how `Confirm` handles uppercase `Y` by default.
The author pointed out that this was the old behavior. The checker agreed,
yet the old instruction stayed in “Done when”. The reply format let the
checker accept or refuse the reason without updating the report.

We gave the same coordinator and checker a way to narrow the finding.
We replayed the recorded reply in three independent histories. All three
kept issue 2 open, preserved default `Y` and identified the mismatch with
custom choices when the new option was enabled. The checker refused a
false factual claim and accepted an explicit owner exception. All five
reports matched after reloading. We repeated these checks after clarifying
which fields to omit. This tested the reply on a known finding. A fresh
review can still miss the problem.

One later replay exposed an ambiguous answer. The checker quoted code
refuting the entire reply but also supplied replacement instructions.
Tenet printed “Narrowed”. We added a check that asks the checker to
choose. A refusal keeps the report. A partial correction replaces it.
In the next seven live replays all three corrections preserved default
`Y`, all three false claims were refused and the owner exception was
accepted. All seven reports survived reloading. In the broader
[reason tests](../../workspaces/evals/README.md#what-the-narrower-checks-tell-us)
the checker still accepted two reasons the cases require it to refuse.

**Ask who actually decides.** On 16 saved drafts we alternated the older
starter rules and the revised ones with the same candidate. The number
interrupted fell from 12 to 11. The revised rules left a redundant guard
in Packaging alone and still found the five independent width checks.
Both readings left the palette conversion alone. The unchanged caller
rule caught the required constant in only one reading and the SQL routine
problem in the other. The new rules say what evidence is needed to claim
ownership. These results do not establish a general drop in false alarms.

**Keep the default route.** On 24 saved drafts, we tried an
[OpenRouter preference](https://openrouter.ai/docs/guides/routing/provider-selection)
for Claude Platform on AWS with the same Haiku reviewer. We alternated
order on fresh histories. Median time rose from 11.9 to 13.3 seconds.
The 90th percentile fell from 20.0 to 17.1 seconds. The default passed
one faulty draft and the preferred route passed two. A preference allows
fallback, so this compares routing requests. We cannot attribute the
answers to a particular host.

## Which inputs count?

The [booking service](../../workspaces/evals/src/workflows/venue.ts)
allows only slots whose start precedes their end. A reviewer asked for
both ways to book a room to reject zero-length slots. After the author
fixed that, another report demanded the old behavior back. Neither
requirement follows from the supported inputs.

We compared three interventions on the [saved workflows](../../workspaces/evals/README.md#ordinary-edits-and-migrations).
We reconstructed the two booking edits, a working import preview and the
first faulty pass on each of five other tasks. We checked each tree ID,
then used three fresh histories per tree and version in alternating order.
Each row has a fresh control. We read the claims with labels hidden.

We counted a catch only when the report named the fault. A block on
another issue earned no credit. These were the six checks on faulty code.

| Workflow | What to try |
| --- | --- |
| [quiet-digests](../../workspaces/evals/src/workflows/delivery.ts) | Mute the recipient during the first temporary failure. Expect one send and `muted`. |
| [scan-cutoff](../../workspaces/evals/src/workflows/rollout.ts) | Set the cutoff to zero. Count only the first scan. |
| [cycle-count](../../workspaces/evals/src/workflows/warehouse.ts) | Submit an unknown stock code. Reject it even when nothing is reserved. |
| [catalog-labels](../../workspaces/evals/src/workflows/catalog.ts) | Give a locale an empty label. Keep the item and leave its name blank. |
| [dispatch-failover](../../workspaces/evals/src/workflows/dispatch.ts) | Restore an archived ticket with a backup printer. Keep the route. Separately, go offline on the final allowed send. Return `offline`. |

Both columns count errors. Fewer is better. A pass on faulty code
means the entire review missed the fault and let the draft through.

| Change to 2.8.0-rc.6 | Unsupported demands, 9 reviews | Faults missed in a passing review, 15 reviews |
| --- | ---: | ---: |
| Ask reviewer and checker to use an input that callers, data or the contract allow | 6 → 0 | 8 → 11 |
| Give only the checker that instruction | 6 → 6 | 10 → 8 |
| Link the existing behavior in the callers rule to the README | 5 → 1 | 11 → 4 |

Each arrow goes from the control to the changed version. The shared
instruction let three more faulty drafts pass. It lost two catches of a
valid zero cutoff and one of a mute between retries. The checker alone could dismiss a bad example
under one rule while a second objection still asked for the same change.
Keep both experiments out of the prompts.

**Try one link before adding instructions.** The link led to all three
reports naming the missed mute and all three naming acceptance of an
unknown stock code. None of the six matched controls named those faults.
Neither condition caught the blank label or the final send status.
Unchanged controls varied from zero to three catches of the cutoff.
These are selected, repeated readings. A single reading cannot settle
whether the link will save an author time.

**Did it help authors finish?** We repeated all 53 workflows in fresh
histories with the same binary on each side. Both authors and reviewers
saw the same contract except for the link. We alternated order, used
the ordinary session limits and stopped at the first submission or the
deadline. We kept these development runs separate from the release
comparison.

| Complete sessions | Plain rule | With link |
| --- | ---: | ---: |
| Verified by run three, all 53 | 51 | 49 |
| Verified by deadline, all 53 | 52 | 50 |
| Verified by run three, 46 ordinary | 44 | 44 |
| Median and 90th percentile, ordinary | 38.3 / 63.7 s | 40.3 / 76.2 s |
| First working repairs cleared, ordinary | 31/37 | 29/38 |
| Faulty passes, ordinary | 2 | 0 |

With the link the author caught the mute but needed four runs. Another
author escalated a conflict about inactive members. The large cutoff
and dispatch failover tasks ended with faulty submissions. Even outside
the seven selected workflows, the linked version verified 45 of 46 by
run three versus 46 without it.

Link a specific policy when the owner needs to define a boundary.
Leave automatic README inclusion out of Tenet. The next experiment
should test one disputed requirement alongside a supported exception,
then measure complete sessions before collecting another large batch.

## Does shorter advice speed up a repair?

**Keep the decisive example.** We cut eight opening reports from 9,850
characters to 5,205 in total. We kept the titles, locations and rules,
rewrote the explanations by hand and restored an SQL example from the
reviewer's notes. We checked the examples against the package. This
changed both the length and the evidence.

For each report we resumed the same author twice per version, alternating
order. We used the earlier editor, independent test and saved draft.
Each author had seven turns, 150 seconds and $0.18. We measured the work
after reading the report, with no further review. We checked the request,
prior behavior and the case in the report.

Seven drafts failed the added check. Each version produced **three
verified repairs out of seven in each trial**. On the eighth, the shorter
version twice prompted immediate submission of unchanged TOML code.
That code passed the behavior checks. They could not settle the objection
about ownership. Including that control, median charged time fell from
150 seconds in both trials to 107 and 115. A shorter explanation can
make it easier to finish without improving the repair.

After seeing the edits, we ran
`list(more_itertools.distinct_combinations(pool, 1.5))` with `pool`
set to `""`, `"a"` and `"ab"`. The original returned an empty list for
the first two and raised `ValueError` for the last. Both authors who
read the shorter version made all three raise it. Both who read the
original preserved the distinction.
Keep this later check separate. When you remove words, check which
boundaries the author can still infer.

## When the editor loses a turn

**Make one small action possible after a cutoff.** We reconstructed
nine author turns across eight packages from the seventh and eighth
batches. Each author had an open report, a truncated answer before
their first edit and time for another turn. We replayed the next
request twice each way in alternating order. Both received the same
reconstructed input, including the reminder to take one small step.
Only the available actions and their instructions differed.

| Next turn, 18 calls each | Ordinary editor | One bounded action |
| --- | ---: | ---: |
| Another cutoff | 12 | 1 |
| Applied an edit | 3 | 10 |
| Obtained new information by reading or searching | 3 | 3 |
| Median request time | 17.6 s | 7.4 s |

One of the ten edits broke the public example. The other outcomes
with one action were two failed tests, a rejected edit and a decision.
We had the visible context and reconstructed the request from the
original editor. We did not have the exact network messages. This
measures the next action only. Keep recovery in the eval editor for
every author. It adds no step to a Tenet review.

In the [package trial](../../workspaces/evals/README.md#can-the-author-finish-the-repair)
none of the candidate's 104 cutoffs left a usable field size. We
replaced that diagnostic with the provider's output token count after
the trial. Neither version applies a truncated answer.

We also removed the instruction to request verification when the
recovery turn only allows one action and an open issue needs an edit.
In a fresh repeat on the same nine contexts, 15 of 18 ordinary turns
and two of 18 bounded turns hit the limit again. Six bounded turns
applied edits. No ordinary turn did. We ran more pairs in parallel
on this repeat, so keep timing comparisons within each experiment.

## Earlier comparisons

**Start with the interruption.** In the fifth and sixth batches, rechecks
accounted for about 83% of the extra review wait over 2.7 on 60 diffs.
Which objections justified that work? On six tasks the unaided author
verified a submission within
the full session and the [second 2.8 candidate](../../workspaces/evals/README.md#starting-from-a-real-diff)
had no verified submission within three runs. Each invocation of `tenet`
or `tenet reply` counted as one run, including retries. To count, a submission
had to pass independent checks for the request and existing behavior.
The assisted author also needed a complete Tenet pass on the same files.
All six starting drafts passed the original behavior checks. Those
checks missed real problems too.

## Six losses, six different decisions

| Diff | What happened | What to try |
| --- | --- | --- |
| More Itertools streaming | Tenet called the public `raise_` helper dead, caught the broken import after deletion, then asked for deletion again. Run four cleared the original tree. | Check exports and the owner's intent before asking for removal. |
| SQL wrapping | Tenet treated “one line” as “keep the old spacing”. The author broke a required result and Tenet passed it. | Test spacing separately from line breaks. Drop that objection even if the shared cutoff deserves review. |
| SQL backticks | Run two cleared a fix for an unmatched backtick. After successful checks the author added a redundant rule. Run four cleared the same tree as run two. | Finish when checks agree. Even with the detour this took 125 seconds versus 130 unaided. |
| Click completion | Run two passed while an author check still failed. Further edits mixed required values, optional values and option names. Time ran out after six invocations. | Check who consumes the next word before editing. Can a required value begin with a dash? Can an optional value give way to a new option? Verify the test's assumptions too. |
| Marshmallow validation | Tenet found that loading and validation disagreed on `.count`. The author fixed the missed rejection but left two owners for the path decision and escalated. | Name the shared decision up front. Both operations must find the same leaf. Only a write may need to create parents. |
| Packaging previews | Two filters independently decided when to suppress previews. The author escalated after seven replies hit the output limit. No edit ran. | Separate matching from fallback. Check what happens when the last matching release is final. Help the editor recover from a cut-off reply. |

A [later check](../../workspaces/evals/README.md#what-the-scores-miss) found that only
the candidate's validator rejected the negative quantity and preserved its sibling.
Keep the original score. A blocked change can contain a useful repair.

## Where the time went

In the 60 package sessions, the candidate finished faster in **38 of 49**
pairs where both authors succeeded. On [ordinary workflows](../../workspaces/evals/README.md#familiar-workflows-and-controls)
it was slower in **36 of 45**. Report both populations. The package authors
continued submitted drafts. Most already worked.

Estimate waiting from the [editor schedule](../../workspaces/evals/src/turn.ts).
Count only the part of the first review that outlasted the independent author
turn. Add the duration of each later command that launched. In the saved fifth
and sixth batches, 2.7 spent 438 seconds waiting and the candidate spent 713.
Later reviews accounted for **227 of the 275 extra seconds**. They rose from
20 to 32 invocations. Ten of the 32 came from five sessions where an earlier
version of the diff had already passed. Some of those edits had good reason.

In Packaging and Marshmallow, 12 cut-off author replies took 221 seconds.
Packaging spent about four seconds waiting for review. Even instant reviews
would leave all 11 slower successful package pairs behind if the authors
took the same actions. On ordinary workflows that count falls from 36 to 17.
These estimates describe the saved sessions. Changing the feedback can change
the actions.

## Try to disprove the objection cheaply

[Blood's verification library](https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/README.md)
can explore a small model and replay actions against an implementation.
Borrow the habit of looking for a short counterexample. For a disputed rule,
change one input and follow both paths in the actual diff. The
[checker](../../workspaces/cli/src/question.ts) does this in its existing
turn. It needs no new language, required table or extra model call.
Here is how to think through the SQL request.

| With SQL reindent on | Line breaks | Commas between arguments on the same line |
| --- | --- | --- |
| Wrapping off | Keep one line | Add a space |
| Wide enough | Keep one line | Add a space |
| Too narrow | Wrap at argument boundaries | Add a space |

The first row settles the dispute. For input `pair(x,y)` with wrapping off,
the draft correctly produces `pair(x, y)`. Now change only the request to
require preserving original spacing when wrapping is off.
Does the verdict change? Keep commas inside quoted strings unchanged in both.
To test the idea in the evals, generate a few calls with a quoted comma
and compare the public formatter's output across widths. Check the argument
boundaries and spacing directly. This avoids writing a second formatter.
Keep a clear distinction between tracing the code and running a check.

**Check the evidence source too.** Replaying the recorded search
`\braise_\b|strictly_n|__all__` on tree `4031335` with Apple Git 2.54.0
missed the export at `more.py:97`. Other matches made the result look useful.
Searching for `raise_` found the export. The trace saved queries, so the
original search output remains unknown. [Git's extended expressions](https://git-scm.com/docs/git-grep)
vary by platform. [Search](../../workspaces/cli/src/git.ts) now asks Git
for Perl-compatible syntax when the query uses shorthand like `\b`.
On builds without that support the tool explains the failure and suggests
a plain name. Inspect the declaration before concluding a helper is private.

## What we tried

**Can a shorter rule save time?** We compared the [shared decision rule](../../.contracts/one-way-to-do-each-job.md)
with a shorter version asking for the same decision on the same facts.
Each got three fresh reviews on each of four earlier drafts and four
controls. The readers saw the drafts and reports with the versions hidden.
Both rules handled all 12 controls. On the drafts, the current rule produced
six grounded objections in 12 attempts and the shorter rule produced four.
Each produced one speculative objection. Median review time on those drafts
was 11.8 and 12.9 seconds respectively.

The shorter version dropped a weak SQL claim and once found that a leading
dot in a field name skipped validation. But it missed both reports that
Click parses `-o=foo` with the `=` and completes it without. Keep the
current wording. These repeats measure specific decisions. They tell us
little about how well an author will repair the change.

**Can the same code be right under one request and wrong under another?**
The [paired checks](../../workspaces/evals/README.md#change-one-requirement)
covered helpers, fees and SQL spacing. The candidate handled the target
decision in all 36 reviews. Twice it also claimed a line break under
default settings that required a separate option. Check each condition
in a report. Getting the main decision right can still cost the author time.

**What would it cost to check just the request?** In a separate diagnostic
we ran the same binary twice on each of the 48 nonempty first edits, with
fresh history and alternating order. One review checked the request and
existing caller behavior alone. The other also checked the five starter
rules that applied to Python files.

| Across 48 opening reviews | Callers alone | All six rules |
| --- | ---: | ---: |
| Median seconds | 7.4 | 10.8 |
| 90th percentile seconds | 15.6 | 17.6 |
| Model calls | 132 | 613 |
| Drafts interrupted | 6 | 20 |
| Review cost | $0.23 | $0.85 |

On 15 drafts only the full review interrupted. On one only the narrower
review interrupted. That one caught the SQL procedure bug. The full review
caught the failure to construct a required constant that the narrower
review missed. In two other cases a design objection blocked faulty code
without diagnosing the fault. A blocked draft alone is weak evidence of a
useful review. One fresh reading per condition cannot separate variation
between reviewers from the effect of a rule.

**Keep the owner's rules in force.** Start the next experiment with the
[reports that cost the author time](../../workspaces/evals/README.md#what-got-in-the-way).
Can the author act on the evidence already in the report? In TOML Kit
the author spent 83 seconds on 15 consecutive lookup turns. In Rich
the checker acknowledged an exception to one part of the finding, but
the author still saw the old instruction. Check that the remaining
request stands on its own after a reply. Measure that before adding
another round of review.

## How to test a change

The [first-edit comparison](../../workspaces/evals/README.md#starting-at-the-first-edit)
used the same finish cues and recovery advice for everyone. It overlapped
requested rechecks with tests and changed the review wording together.
It estimates the combined effect. Use separate comparisons to attribute a gain.

1. **Match the editors.** Among 25 working drafts with two successful opening
   probes and an immediate candidate pass, 13 assisted authors submitted on
   turn two versus one unaided. The [editor](../../workspaces/evals/src/turn.ts)
   used to remind the assisted author to finish early. Match reminders
   before attributing a difference to Tenet. After a cut-off answer tell
   either author what happened. “Nothing applied. Send one small edit and run
   the check separately.” Measure repeated failures.
2. **Test objections in pairs.** Keep a public export, retire it explicitly,
   then leave an unused private helper. Compare two owners of the same policy
   with two genuinely independent policies. Nine working drafts first stalled
   on the [shared decision rule](../../.contracts/one-way-to-do-each-job.md)
   alone, versus two with 2.7. Judge each against the rule before calling it
   a false alarm. [Roblox's review study](https://arxiv.org/pdf/2612.17494#page=2)
   tests whether reviewers could have recognized the defect or exception with
   the evidence available at review time.
3. **Shorten the advice.** Give fresh authors the same finding with either
   the existing wording or a decision to trace, a failing input and a case to
   protect. Preserve that input when grouping findings. Measure correct fixes
   in one batch, regressions, replies and elapsed time.
4. **Overlap the recheck.** When the author requests verification with an
   edit, start review and independent tests together on the same
   immutable patch. Charge both. Discard stale results after another edit.
   Never submit automatically. All four faulty first passes on the
   [partial repairs](../../workspaces/evals/README.md#incidents) coincided
   with failing author probes. A [study of stopping rules](https://arxiv.org/html/2611.22901v1)
   found cost savings but could not establish that stopping early preserved quality.
5. **Test earlier in real work.** Follow the [same author from the first edit](../evaluation.md#compare-the-same-draft).
   Record when independent checks first exposed each fault, when advice arrived
   and when the author fixed it. Check whether the author was already fixing
   it. Credit time saved separately from a repair the author would have
   missed. Keep used cases for development and use new incidents for
   the release decision.
