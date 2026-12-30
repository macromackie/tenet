---
type: benchmark
title: Did the advice lead to a repair?
description: Give a fresh agent the review and test what still works after its edit.
generated: { by: codex/gpt-6, at: "2026-12-24T08:14:10Z" }
sources:
  - id: residual
    resource: https://arxiv.org/abs/2610.25899
  - id: maintain
    resource: https://arxiv.org/abs/2610.14768
  - id: spaghetti
    resource: https://arxiv.org/html/2612.25624v2
  - id: finecr
    resource: https://arxiv.org/html/2612.01019v1
  - id: deletion
    resource: https://arxiv.org/html/2611.29162v2
  - id: c-crab
    resource: https://arxiv.org/html/2603.23448v3
---

# Did the advice lead to a repair?

The [single-file comparison](../../workspaces/evals/studies/early.md#repairs) gave two fresh agents
one attempt. [Five of six tasks](../evidence.md#did-tenet-help-the-author) left no room
for the unaided agent to improve. The [workflows](../../workspaces/evals/studies/early.md#workflows)
let both agents choose where to edit, run code and try again.

## Choose the starting point

For a real incident, start at the revision where the failure still occurs. Give
the author the original symptom. Reproduce the failure and confirm that the
maintainer's accepted fix passes. Keep the fix and later history out of the
author's checkout. Test a plausible partial fix to see whether the check can
detect the missing behavior. The [12 partial fixes](../../workspaces/evals/partials)
exercise this distinction. In one, stripping a tag around a heading works with
double quotes but leaves part of the attribute behind with single quotes. A
reviewer gave that exact counterexample and the assisted author repaired it.
A review of a [partial Click fix](../../workspaces/evals/partials/click.yaml)
passed without mentioning the remaining chained completion failure.

Keep an ordinary sample of drafts and a separate set of submissions known to fail.
SWE-Residual compared a clean start with a previous agent's unfinished work on
the same task. All five agents did worse when continuing the work.[^residual]
The selected failures tell us how hard it is to recover. Only the ordinary
sample tells us how often an author needs that help.

**Real review drafts.** The [c-CRAB data](https://github.com/c-CRAB-Benchmark/dataset#benchmark-data)
includes 42 behavioral tests and 192 structural tests.[^c-crab] The
[review set](../../workspaces/evals/README.md#review-a-pull-request)
uses upstream commits and independent behavioral checks. Also check
whether the author had already fixed the fault by the time Tenet ran.
Check that the test fails at review time and passes on the merged change. Give both
authors the same pre-review diff and visible request. Hide the comment, test and
merged patch. Pair each defect with a safe change that should draw no complaint.
These cases were selected for repair with human feedback. Keep them separate from
ordinary work when measuring speed or the frequency of defects.

## Trace a pair

1. Look at the first result on each side. Read the actual advice and the author's edits.
   Did the review find something the author missed? A useful finding can still tie if
   the unaided author found the same mistake.
2. Compare the two follow-ups. Both authors start fresh. If one failed, check which
   behavior broke and inspect the inherited code. Was the same decision spread across
   two paths? Did the next author have to rediscover an exception?
3. For each hidden check, find the requirement in the request, examples, contracts or
   code the author saw. In an early studio trial, a link pointing to a missing
   member still worked. Only the check required that link to fail. The request
   now distinguishes a studio-owned link from a missing member.
4. Compare the time and cost of the whole task. If both authors failed, give a fresh
   author a verified explanation of the defect and what the fix must preserve. Keep
   the same conditions and record that attempt separately. For a judgment about design,
   have a reader compare the two changes without knowing which received advice.

## Compare the advice

Keep the draft and budget fixed. In separate runs, give the author the original
issue, just the file location or a short example of the same failure. Try this
example for the [warehouse](../../workspaces/evals/src/workflows/warehouse.ts).

> Ship two units from a hold of five. Inventory keeps three reserved, but the carrier
> labels all five.
>
> **Done when** the first label shows two, the remaining three can still ship and
> restoring the log gives the same result.

Use only evidence available to the reviewer. Check whether the author fixed the
cause and preserved the other behavior. On a draft that passed review despite
failing the request, compare silence with the usual pass message and a reminder
to verify the request separately. Include a correct draft to catch unnecessary edits.

## Compare the next change

First run the checks the prior author had to pass. Then check whether the next task
already works. SWE-Maintain compared authors inheriting developer and agent code.
When earlier checks passed and the next task still required work, the study found
no clear disadvantage to inheriting agent code.[^maintain]

For cases that meet both conditions, try [two different requests](../evaluation.md#check-the-whole-design)
on independent copies of each result. Include the maintainer's solution so a task
that's hard on every version is easy to spot. SpaghettiCodeBench uses five such
tasks on each passing project and on a reference version.[^spaghetti]

## Hard cases worth trying

| Request | What a good change preserves | A tempting mistake |
| --- | --- | --- |
| [Close a branch](../../workspaces/evals/cases/close-a-branch.yaml) | Staff access ends, historical loans remain readable by authorized users and tool retirements can be traced. | Assume a delete cascade fires when a column changes. |
| [Cancel a booking](../../workspaces/evals/cases/delete-cancelled-bookings.yaml) | Its passes stop working, another booking's pass still works and the deposit is released. | End every pass or look up passes after the loan ID is gone. |
| [Remove extensions](../../workspaces/evals/cases/no-more-extensions.yaml) | Borrowers still get an accurate reminder with a return date. | Silence the email or change only the route. |
| [Migrate a formatter](../../workspaces/evals/cases/migrate-calendar.yaml) | Existing callers keep their output and new work uses the shared formatter. | Force all callers to migrate now or leave two permanent implementations. |

These examples are public. Use them to develop the checks. Set aside [unseen incidents](../evaluation.md#make-the-hard-cases-fair)
for final testing. Keep them out of development.

## Separate a bad edit from a broken check

Distinguish an edit that never applied from one that applied and then failed a test.
Show the author the current code and the failure before asking for another decision.
An experiment whose result arrives [after the final decision](../evidence.md#what-the-saved-runs-revealed)
cannot help that author. Count failed attempts against the budget and judge the work
by the final result.

A missing test dependency leaves the result unknown. Fix the check and
[run it on both saved versions](../../workspaces/evals/studies/early.md#workflows)
without calling either author again. Keep the original results and say which conclusions changed.

For example, the [stocktake check](../../workspaces/evals/src/workflows/warehouse.ts)
originally compared entire reservation records. Both authors added a sequence number
to identify the newest reservation. The check now compares which holds survived and
what each promised. [Replaying both runs](../../workspaces/evals/studies/early.md#workflows)
showed three more cases where both changes passed, two unaided and one assisted.

Try each check on the starting fault, a reference fix, a different valid solution and a patch
that removes the feature. In the [calendar task](../../workspaces/evals/cases/example-that-is-fine.yaml),
the example under “Bad” must break the rule. Both SQL and JavaScript can demonstrate the
mistake of using the server's day. Deleting the example fails the task.

## Why check the feature too?

In FineCR the strongest model identified every reference issue in 45.8% of 349 review rounds.
Given human feedback, 86% of its proposed repairs passed the judge. These were separate tasks on ten
Python projects, so the second number cannot tell us how useful its own reviews were.[^finecr]

Across three models in another study, agents removed the feature in 65 of 375 attempts with a deletion
check disabled and 9 of 375 with it enabled. The study used 25 seeded changes and the author worked
for the checker vendor. This is a reason to test feature preservation independently.[^deletion]

[^residual]: [SWE-Residual](https://arxiv.org/abs/2610.25899), October 19, 2026.
[^maintain]: [SWE-Maintain](https://arxiv.org/abs/2610.14768), October 10, 2026.
[^spaghetti]: [SpaghettiCodeBench, Figure 1](https://arxiv.org/html/2612.25624v2), December 19, 2026.
[^finecr]: [FineCR, Tables 8 and 10–11](https://arxiv.org/html/2612.01019v1), December 1, 2026.
[^deletion]: [Fixed or Deleted?, Table 5](https://arxiv.org/html/2611.29162v2), November 25, 2026.
[^c-crab]: [Code Review Agent Benchmark, Tables 3 and 4](https://arxiv.org/html/2603.23448v3#S4.SS4), April 7, 2026 revision.
