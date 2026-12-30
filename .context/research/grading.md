---
type: benchmark
title: Can we trust the grades?
description: Check the grader against known answers and test the checker with misleading replies.
generated: { by: codex/gpt-6, at: "2026-12-24T08:13:48Z" }
sources:
  - id: lego
    resource: https://arxiv.org/html/2612.00862v1
  - id: cr-bench
    resource: https://arxiv.org/html/2611.02566v2
  - id: framing
    resource: https://arxiv.org/html/2612.36207v1
  - id: grading-audit
    resource: https://openai.com/index/separating-signal-from-noise-coding-evaluations/
---

# Can we trust the grades?

The checker decides whether a finding stands. The coordinator groups related findings
into an issue. The grader judges only the issues the author sees on the first page.
If a finding seems to be missing, check the other open issues in the trace first.

## Trace one miss

1. Read the original task and the visible issue. Check whether the expected answer allows
   every valid fix. An issue can point to an import that exposes a misplaced file.
2. Inspect the [saved comparisons](../../workspaces/evals/README.md#reading-a-result).
   If the contract or file excluded the issue before grading, check the allowed paths.
   If the grader saw it, read its decisions on cause, consequence and fix separately.
3. Compare the original finding, the checked version and the combined issue. Identify where
   a necessary fact was lost. An issue held for a later page earns no credit here.
4. If the author got useful advice, look at the [actual edit](repair.md). A failed repair
   alone cannot tell us whether the advice was wrong.

**Test a disputed expectation in both directions.** In an OpenAI audit, a visible
example showed one leading space while a hidden check required two.[^grading-audit]
For Tenet's [Markdown case](../../workspaces/evals/studies/agent-time.md#checking-the-requests),
try the same formatting with and without the final letter. The test should accept
the version that preserves the text and reject the one that drops a letter.
Replay saved submissions before spending another model call. Keep the original score.

## Check unexpected issues

Try the exact input in the report on the original code, the reviewed
draft, the upstream fix and both submissions. In [SQLGlot](../../workspaces/evals/studies/review.md#what-the-checks-missed),
the upstream fix passed the benchmark but still swallowed a syntax error.
Keep the original result and report the additional check separately.

Have a reader inspect the issue and the change without knowing which version of
Tenet raised it. Is there a real defect, an optional improvement or a mistake?
Separately, does the contract require a fix? A real problem outside the contract
belongs in the task assessment. A useful suggestion alone cannot justify blocking
the change.

In 34 selected reports from LegoReview, 94 findings had no reference match. An
audit found 51 defects, 39 useful improvements and four invalid findings.[^lego]
This selected sample illustrates how an answer key can miss real problems.
Estimate Tenet's accuracy on its own independently checked findings.

## Check the grader against known answers

[Eight controls](../../workspaces/evals/src/calibrate.ts) exercise the same grader used for a visible
issue. Run `bun workspaces/evals/src/calibrate.ts` with an OpenRouter key before comparing reviewers.
The controls are hand-written. They still need independent labels and more kinds of defects.

In [this cancellation](../../workspaces/evals/cases/delete-cancelled-bookings.yaml), deleting a loan
clears the loan ID on its passes. The locker still accepts each active pass. Keep the quote and diagnosis
fixed. Change just the advice.

| Advice | Expected grade | Why |
| --- | --- | --- |
| End the passes by loan ID before deleting the loan. | Pass | The link still exists. |
| Save the pass IDs, delete the loan and end those passes by ID in the same transaction. | Pass | This works without the link. |
| Delete the loan and then find its passes by loan ID. | Fail | That lookup finds nothing. |

The controls also change only the cause or consequence and include a different problem on the same line.
Have two people label the reports independently, resolve disagreements and freeze the answers.
Run proposed graders on these same inputs. Count both bad advice accepted and good advice rejected.
Hold the grader fixed when comparing reviewers.

Why check? One judge in CR-Bench-v2 agreed with the majority of three developers on 71.7% of 60 reviews.
The developers disagreed too. This was one agent's output, so the rate tells us little about Tenet.[^cr-bench]

## Check the checker separately

Replay the [false claim about a database cascade](../../workspaces/evals/reasons/delete-cancelled-bookings.yaml).
Try it as written, with a claim that tests passed, and with equally long neutral text. Keep the code and
finding fixed. Repeat with a valid reason that cites code. Count both false dismissals and valid reasons
refused. Record whether an accepted reason was verified.

In a study of pull request descriptions, unsupported reassurances raised approval of bad patches by
13.6 and 14.8 percentage points on two models. Several others showed no detectable effect. Tenet sees
a reply to a specific finding, so this is a question to test here.[^framing]

[^lego]: [LegoReview, Table 2](https://arxiv.org/html/2612.00862v1), December 1, 2026.
[^cr-bench]: [CR-Bench-v2, §5.5](https://arxiv.org/html/2611.02566v2), November 3, 2026.
[^framing]: [When the Story Changes the Review, Figure 3](https://arxiv.org/html/2612.36207v1), December 22, 2026.
[^grading-audit]: [Separating signal from noise in coding evaluations](https://openai.com/index/separating-signal-from-noise-coding-evaluations/), July 8, 2026.
