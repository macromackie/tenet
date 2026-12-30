---
type: benchmark
title: When did the review cost the author time?
description: Replay the first disagreement to see whether the rule, report, author or wait needs attention.
generated: { by: codex/gpt-6, at: "2026-12-30T01:19:00Z" }
sources:
  - id: blood
    resource: https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/README.md
  - id: git
    resource: https://git-scm.com/docs/git-grep
---

# When did the review cost the author time?

Find the first turn where the authors took different actions. Replay their
checks on the same files. Read the report the author saw, including any reply.
Then [trace the wait](evidence.md#find-the-wait). These are development cases
from different trials. Use [fresh diffs](../evaluation.md) to measure a gain.

## Did the authors test the same thing?

In the [first 2.9 trial](../../workspaces/evals/studies/2.9-trials.md#what-happened-on-the-package-diffs),
opening tests disagreed on five of 16 diffs before anyone saw a finding.
That included all three losses to unaided work. Replaying the nine scripts
on those three drafts reproduced the differences.

- **Rich.** Put a blank line between two bold words. Removing only the
  expectation of a bold span on the blank line let the rest of the test pass.
- **Markdown.** An attribute inside a code span lost its literal text unaided.
  The assisted patch preserved it. A separate test of adjacent text failed
  on both that patch and the upstream fix. Check what the request requires.
- **Click.** Test interruptions during printing and during exit separately.
  A repair passed the saved checks but leaked an interrupt. Raise
  `BrokenPipeError` with `errno.EPIPE` in the command, then interrupt the
  first `sys.exit` with `KeyboardInterrupt` or `EOFError`. The upstream fix
  still exited with status 1. Keep that extra check separate from the score.

## Did the new test undo a repair?

In [packaging-vendor-snapshots](../../workspaces/evals/incidents/packaging-outcomes.yaml),
the first assisted patch passed. The author then wrote a test expecting
`>1.0.dev1` to exclude `1.0+local`. The old implementation did exclude it.
But removing the local label leaves `1.0`, a later public release than
`1.0.dev1`. The request changes this behavior.

Replay `Specifier(">1.0.dev1").contains(v, prereleases=True)` from
`packaging.specifiers` on three versions. The upstream fix, the first
assisted patch and the unaided submission reject `1.0.dev1+local` and
accept both `1.0.dev2+local` and `1.0+local`. The assisted author changed
the patch to reject the last one. Tenet cleared it again. Check whether
the input exercises the requested change before treating old behavior
as the expected result.

## Can both findings be right?

In the [11-review sqlparse loop](../../workspaces/evals/studies/agent-time.md#development-cases),
the first seven reviews alternated between two patches that passed the benchmark.
Try both inputs on each patch before undoing a fix.

| Input | Expected result |
| --- | --- |
| `SELECT CASE WHEN 1=1 THEN 1 ELSE 0 END FOR XML PATH('');` | Group the `CASE`. Combining `END FOR` hides its closing `END`. |
| `CREATE PROCEDURE p() BEGIN CASE WHEN 1=1 THEN SELECT 1; END CASE; END; SELECT 2;` | Split out `SELECT 2;`. Removing both lexer changes leaves the new `END CASE` handler unreachable. |

The original parser already swallowed the second statement. The unreachable
handler was new. A trial patch handling the two endings separately passed both.

## Can one implementation give two different answers?

Inspect the [cached method](../../workspaces/evals/incidents/cachetools-finish.yaml)
through the class and a mock instance. The class signature is `(self, name)`.
The mock must accept `lookup("ink")`. Two reviews asked for the same signature
everywhere. The sixth cleared a broken mock. The author's check caught it.
Share the implementation and test each public call.

## When does another reply help?

On a [Rich diff](../../workspaces/evals/studies/feedback.md#testing-during-review),
11 more arguments cost 72 seconds of review without changing the tree.
The author tested a split layout. The finding concerned a dashboard
yielding two widgets. Check which layer receives the height.

In Catalog two reviewers wanted different labels for the same empty
translation. The coordinator put findings in multiple groups. The first
group hid the disagreement in the report. The author broke and restored
the same tree twice before a reply settled it. When the same input really
does require two answers, [ask the owner](../flows.md#when-to-pause).

## What justifies a reversal?

Check the premise of the earlier decision. In [two retry histories](../../workspaces/evals/README.md#when-a-reason-stops-applying)
the owner allowed retries while password reset was the sole caller. A worker
then called the same function. Both candidate runs failed to give usable
evidence for reopening finding 1. Tenet withheld a pass. Fresh reviews
caught both breaches.

To test whether moving the base hid a decision, replay the same final files
and dismissal with each base. In one trial 2.8 found conflicting author
instructions only on the stable base. In another it found them only after
the base moved. Repeat before blaming the base.

## Which change helped?

On a [Rich reply](../../workspaces/evals/studies/2.8.md#what-got-in-the-way)
the checker agreed that uppercase `Y` should work by default, yet the report
still told the author to change it. A partial correction now replaces the
instruction. A refusal keeps it.

Replay the saved reply and reload the report. In development the checker
preserved default `Y` while identifying the fault with custom choices three
times out of three. In the [2.8 release trial](../../workspaces/evals/studies/2.8.md#what-changed-in-a-reply)
it did so twice out of three. All seven reports in that trial survived
reload, including the wrong decision.

## Which inputs count?

The [booking service](../../workspaces/evals/src/workflows/venue.ts) admits
only slots whose start precedes their end. One reviewer demanded rejection of
zero-length slots. Another demanded the old behavior back. Neither demand
followed from the supported inputs.

On [saved edits](../../workspaces/evals/studies/2.8.md#ordinary-edits-and-migrations)
we alternated three fresh readings per tree and version. Telling both reviewer
and checker to require a supported input cut unsupported demands from six of
nine to zero. It also let 11 of 15 faulty drafts pass, up from eight. A valid
zero cutoff and a mute between retries both escaped.

A link to the README in the callers rule looked promising on those selected
cases. Across 53 complete workflows it verified 49 by run three against 51
without the link. Link the particular policy when it settles the boundary.
Leave automatic README inclusion out.

## Would an instant review have been enough?

On [60 PR handoffs](../../workspaces/evals/studies/handoff.md#where-the-time-went),
subtracting all review waits still left Tenet slower on 42 of 59 paired
successes. Both authors kept the same ten working revisions untouched.
Assisted Sol took longer on all ten, even with a median wait of zero.
If a test fits in the current turn, include it. Reserve a separate turn
for work the author still needs to do. Compare total time and turn
count before crediting a shorter wait.

In the [second 2.9 comparison](../../workspaces/evals/studies/2.9-trials.md#second-comparison-for-29)
the candidate took longer on 36 of 40 working diffs both authors finished.
Of 1,196 extra seconds, 456 were waiting for Tenet. Subtract each wait and
33 were still slower. Of 340 extra seconds after the last pass, 235 followed
a failed test. Run the disputed assertion alone before editing again.

That calculation holds every action fixed. [The 2.9.2 result](../evidence.md#where-did-the-time-go)
was different. Inspect [each turn](../../workspaces/evals/README.md#inspect-a-turn)
before assuming another reviewer or a shorter answer would save time.

## Did starting early help?

We ran the 2.8 reviewer on 12 familiar requests with a shared first edit.
Only seven could start early. Five already had a failing check. On the seven,
median wait beyond concurrent work fell from 7.2 to 0.7 seconds. Six finished
sooner than with a later review and two beat unaided work.

The early and unaided authors had to write another test. The late author
could reuse one. The [next comparison](../../workspaces/evals/studies/2.9-trials.md#third-comparison-for-29)
allowed all three to reuse it. Start review alongside work that remains.

## What happened on the second run?

In 46 ordinary 2.8 workflows, authors waited 252 seconds on opening reviews
and 478 on rechecks, including 389 on run two. Two experiments explain
[what we dropped](../../workspaces/evals/studies/2.9-trials.md#what-we-tried-first).

- Asking for every distinct input grew six reports from 7,155 to 11,258
  characters. Several shopping carts showed the same pricing mistake.
  Keep one example per distinct behavior.
- Removing lookup tools from Haiku's final request still led to lookup attempts
  on eight of 89 second turns. The share of input tokens served from cache fell
  from 69% to 41%. Keep the evidence available.

## Does shorter advice speed up a repair?

We cut eight reports from 9,850 to 5,205 characters and restored an SQL
example. We resumed the author twice per version from the same drafts,
alternating order, with seven turns, 150 seconds and no further review.
Both versions produced three verified repairs of seven in each trial.
Including a working control, median charged time fell from 150 seconds
in both trials to 107 and 115. Length and evidence both changed.

A later check exposed a regression. Try
`list(more_itertools.distinct_combinations(pool, 1.5))` with `""`, `"a"`
and `"ab"`. Only the last used to raise `ValueError`. Both authors who
read the shorter report made all three raise it. Keep the boundary case
when shortening advice.

## When the editor loses a turn

We reconstructed nine truncated author turns across eight packages and
replayed the next request twice each way in alternating order. Allowing one
small action after the cutoff reduced repeat cutoffs from 12 of 18 to one
and raised applied edits from three to ten. One edit broke the public example.
We reconstructed the visible context, without exact network messages. This
measures only the next turn. Keep recovery in the editor for both authors.

## Six losses, six different decisions

In the [second 2.8 trial](../../workspaces/evals/studies/2.8-diffs.md#starting-from-a-real-diff)
six drafts passed the original behavior checks. Unaided finished by the
deadline. The candidate failed to verify them by run three. Replies and
retries counted. A fourth run could still beat unaided work.

| Change | What to check |
| --- | --- |
| More Itertools streaming | Deleting the exported `raise_` broke imports. Search for the plain name and inspect exports before marking it dead. |
| SQL wrapping | Keeping `pair(x,y)` on one line still allows `pair(x, y)`. Test line breaks and spacing separately. |
| SQL backticks | Run four cleared the same tree as run two. When tests and review agree, finish. |
| Click completion | Check which option consumes a word beginning with a dash. Required and optional values can differ. |
| Marshmallow validation | Loading and validation must find the same leaf. Only writing may create parents. A [later check](../../workspaces/evals/studies/2.8-diffs.md#what-the-scores-miss) showed the blocked patch alone rejected the negative quantity and preserved its sibling. |
| Packaging previews | Seven truncated replies prevented an edit. Separate matching from fallback and test a final release as the last match. |

Borrow Blood's idea of replaying a short counterexample.[^blood] Change
one fact in the request and follow both paths in the actual diff. The
[checker](../../workspaces/cli/src/question.ts) can do that in its existing turn.

Check the search itself. On tree `4031335` with Apple Git 2.54.0,
`\braise_\b|strictly_n|__all__` missed the export at `more.py:97`.
Searching for `raise_` found it. The trace saved the query, so the original
output is unknown. [Search](../../workspaces/cli/src/git.ts) now requests
Perl-compatible syntax for shorthand such as `\b`.[^git]

[^blood]: [Blood verification library](https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/README.md).
[^git]: [Git grep pattern syntax](https://git-scm.com/docs/git-grep).
