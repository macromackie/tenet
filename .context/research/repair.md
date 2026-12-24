---
type: benchmark
title: Did the advice lead to a repair?
description: Give a fresh agent the review and test what still works after its edit.
generated: { by: codex/gpt-6, at: "2026-12-24T05:18:34Z" }
sources:
  - id: finecr
    resource: https://arxiv.org/html/2612.01019v1
  - id: deletion
    resource: https://arxiv.org/html/2611.29162v2
---

# Did the advice lead to a repair?

The [single-file comparison](../../workspaces/evals/README.md#repairs) gave two fresh agents
one attempt. [Five of six tasks](../evidence.md#did-tenet-help-the-author) left no room
for the unaided agent to improve. The [workflows](../../workspaces/evals/README.md#workflows)
let both agents choose where to edit, run code and try again.

## Trace a pair

1. Look at the first result on each side. Read the actual advice and the author's edits.
   Did the review find something the author missed? A useful finding can still tie if
   the unaided author found the same mistake.
2. Compare the two follow-ups. Both authors start fresh. If one failed, check which
   behavior broke and inspect the inherited code. Was the same decision spread across
   two paths? Did the next author have to rediscover an exception?
3. For each hidden check, find the requirement in the request, examples, contracts or
   code the author saw. In an early studio trial,
   a link pointing to a missing member still worked. Only the check required that link
   to fail. The request now distinguishes a studio-owned link from a missing member.
4. Compare the time and cost of the whole task. If both authors failed, give a fresh
   author a verified explanation of the defect and what the fix must preserve. Keep
   the same conditions and record that attempt separately. For a judgment about design,
   have a reader compare the two changes without knowing which received advice.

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

Count an edit that cannot be applied as a failed attempt. Let the agent recover within
its budget and judge the task by the final result. A missing test dependency leaves the
result unknown. Fix the check and [run it on both saved versions](../../workspaces/evals/README.md#workflows)
without calling either author again. Keep the original results and say which conclusions changed.

For example, the [stocktake check](../../workspaces/evals/src/workflows/warehouse.ts)
originally compared entire reservation records. Both authors added a sequence number
to identify the newest reservation. The check now compares which holds survived and
what each promised. [Replaying both runs](../../workspaces/evals/README.md#workflows)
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

[^finecr]: [FineCR, Tables 8 and 10–11](https://arxiv.org/html/2612.01019v1), December 1, 2026.
[^deletion]: [Fixed or Deleted?, Table 5](https://arxiv.org/html/2611.29162v2), November 25, 2026.
