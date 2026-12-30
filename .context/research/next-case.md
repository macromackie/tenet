---
type: benchmark
title: What can follow END?
description: Six SQL inputs show how a repair can fix one separator and leave two others broken.
generated: { by: codex/gpt-6, at: "2026-12-26T17:23:00Z" }
sources:
  - id: mysql
    resource: https://dev.mysql.com/doc/refman/8.4/en/case.html
  - id: comments
    resource: https://dev.mysql.com/doc/refman/8.4/en/comments.html
  - id: language
    resource: https://blood-lang.org/
  - id: blood
    resource: https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/README.md
  - id: replay
    resource: https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/conform.blood
  - id: other-blood
    resource: https://github.com/jkindrix/blood
  - id: hypothesis
    resource: https://hypothesis.readthedocs.io/en/latest/stateful.html
  - id: pbt-bench
    resource: https://arxiv.org/html/2605.15229v4
---

# What can follow END?

**When code remembers a value, vary what happens before its next use.**
In the [SQL review](../../workspaces/evals/studies/2.8.md#what-got-in-the-way),
the author taught the splitter to remember `END` so it could recognize
`END CASE`. Tenet caught a semicolon that should have cleared that memory.
The author fixed the semicolon. Tenet passed a change that still cut a
procedure in two at the end of a sum.

## Replay the repair

In [MySQL](https://dev.mysql.com/doc/refman/8.4/en/case.html), a `CASE`
expression ends with `END`. A procedural `CASE` statement ends with `END CASE`.
The second report used two bare expressions as statements. Test the same
claim with a valid pair. Let `E` stand for `CASE WHEN 1 THEN 1 END` and
`P` for `CASE WHEN 1 THEN SELECT 1; END CASE;`.

Put each body in `CREATE PROCEDURE p() BEGIN … END; SELECT 2;`.
Expect the whole procedure followed by a separate `SELECT 2;`.

| Body | First draft | First repair | Submitted repair |
| --- | --- | --- | --- |
| `P` | Joined | OK | OK |
| `SELECT E; P` | Joined | Split early | OK |
| `SELECT E, E;` | OK | Split early | Split early |
| `SELECT E + E;` | OK | Split early | Split early |
| `SELECT E AND E;` | OK | OK | OK |
| `SELECT E; SELECT E;` | OK | OK | OK |

“Joined” means the procedure swallowed `SELECT 2;`. “Split early” means
the outer `END;` became a statement of its own. The submitted repair
processed the keyword `AND` but skipped the comma and `+`. It mistook the
next expression for the end of a procedural statement.

On December 26, 2026 we tested the three trees reviewed by 2.8.0-rc.4
on [`sql-routine-decisions`](../../workspaces/evals/incidents/sqlparse-progress.yaml)
in the [package sandbox](../../workspaces/evals/src/incidents/environment.ts).
The four checks agreed on every row. We compared statement text from
`split`, `parse` and `parsestream`, then checked that `strip_semicolon=True`
removed only the outer terminators. The upstream fix matched the first
draft on these inputs. A temporary version that allowed only whitespace
and comments between `END` and its suffix passed all six and the original
task checks. This replay leaves the original grades intact.

## Choose the next check

[Blood](https://blood-lang.org/) here means Anomaly's language.
[jkindrix/blood](https://github.com/jkindrix/blood) is a separate project.
Anomaly's [verification library](https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/README.md)
separates exploring a finite model from checking the implementation.
Its [replay code](https://github.com/anomalyco/blood/blob/v0.0.23/pkg/verify/conform.blood)
can follow a shortest path to a state and try the next action. It also
offers a separate check of each action's output. A splitter can finish
with an empty buffer after emitting the wrong statements.

Here six fixed inputs suffice to expose the mistake. When a later call
needs an earlier result, [Hypothesis rules](https://hypothesis.readthedocs.io/en/latest/stateful.html)
can reuse generated values and shorten a failing sequence. For example,
recall a [ticket](../../workspaces/evals/src/workflows/dispatch.ts) as
the printer returns busy. Expect `recalled` and no second send. If the
printer succeeded before recall, retrying the same ID should return
`sent`, also without printing twice.

## Did a more specific question help?

**Keep the current wording.** All six opening reports caught the fault.
With the current wording all three authors verified a repair in one batch.
With the experimental wording one did.

In [PBT-Bench, Table 2](https://arxiv.org/html/2605.15229v4), Claude Opus 4.8
found 80.8% of injected bugs with Hypothesis and a goal of covering
the specification. With detailed instructions it found 81.0%.
That small difference was inconclusive. We tested a single reminder in
live repair sessions.

In 2.8.0-rc.5 the [reviewer and checker](../../workspaces/cli/src/question.ts)
both see “Change one condition to find the boundary.” A separate
experimental build used “If the code remembers a value,
try the next use with and without an event that should clear it.”

We ran three [pairs](../evaluation.md#compare-the-same-draft) on the first
repair and three on the working version, alternating which wording went
first. Each author started fresh and ran an independent test before
seeing feedback. Both versions used the same models, contracts and limits.
The authors never saw the six extra checks. We graded their edits against
those checks separately and read the reports with version labels hidden.

| Over three pairs per starting point | Current | Experimental |
| --- | ---: | ---: |
| Verified repairs after one batch of edits | 3 | 1 |
| Verified repairs by the deadline | 3 | 2 |
| Median seconds on faulty code | 63.2 | 192.6 |
| Working versions verified without edits | 3 | 3 |
| Median seconds on working code | 26.2 | 28.5 |
| Total model cost for all six sessions | $0.11 | $0.23 |

All six authors' opening tests missed the faulty split. Each version
produced one report about `+` and two about commas. One experimental
report wrongly said the old splitter handled the sum. We reproduced
the early split on the original code too. The author fixed the sum
but broke `END CASE`. Tenet passed that edit. The author's own test
caught it and the next edit worked.

Another experimental report asked the author to share one rule for
recognizing `END CASE` between the splitter and the parser. The author
passed the behavior checks after one edit but ran out of turns addressing
the design issue.
In that one session, the second experimental trial on faulty code,
seven of the author's 18 turns produced no usable answer. We charged
the full 300 seconds for the session. The table includes that result.
These are repeats on one incident. They cannot tell us how often either
delay would recur.

**What the six inputs missed.** After seeing a repair that allowed only
whitespace before the suffix, we tried an
[inline comment](https://dev.mysql.com/doc/refman/8.4/en/comments.html).
With `END /* gap */ CASE`, the original code, the first repair and the
working control kept `SELECT 2;` separate. One verified submission per
version and the unsubmitted edit swallowed it. Keep those scores and
report this later check separately. When testing what clears a remembered
value, include something that should leave it alone.
