---
type: benchmark
title: Did the reviewer see the evidence?
description: Change one piece of evidence and replay the same defect and its safe counterpart.
generated: { by: codex/gpt-6, at: "2026-12-26T17:30:00Z" }
sources:
  - id: sweep
    resource: https://arxiv.org/html/2611.35250v1
  - id: raven
    resource: https://arxiv.org/html/2612.34761v1
  - id: roblox
    resource: https://arxiv.org/pdf/2612.17494
  - id: civer
    resource: https://arxiv.org/html/2610.36010v1
  - id: trajectories
    resource: https://arxiv.org/abs/2611.31316
  - id: flash
    resource: https://arxiv.org/html/2612.45092v1
---

# Did the reviewer see the evidence?

[Removing extensions](../../workspaces/evals/cases/no-more-extensions.yaml) deletes a route and the
function it calls. An unchanged [email](../../workspaces/evals/repository/src/mail/messages.ts) promises
borrowers they can “keep it longer”. Searching for the deleted function name will never find those words.

## Check the rule first

In [two workflow runs](../evidence.md#what-the-saved-runs-revealed), three faulty
drafts passed without a finding. They call for different experiments.

- **Missing policy.** The [studio contract](../../workspaces/evals/src/workflows/studio.ts)
  describes a member leaving. The requests also specify who can read private notes
  and what access pauses during a suspension. A file can match a contract whose
  words leave these decisions open. Try a rule covering suspension and reinstatement.
  Test an exception for links owned by the studio. Keep the draft and reviewer fixed.
- **Missing finding.** The [warehouse contract](../../workspaces/evals/src/workflows/warehouse.ts)
  requires the carrier and inventory to agree. The draft handles a partial shipment
  in inventory but leaves the carrier reading the full quantity. Find out whether
  the reviewer saw the carrier code. A missing finding alone cannot establish that.

In separate runs, give the warehouse reviewer just the path to `src/manifest.js`,
then the relevant lines. If only the lines help, test how to put that evidence in
reach on a fresh case. In SWE-sweep, naming files from the reference fixes roughly
doubled repair rates on two models.[^sweep] Those agents were hunting for bugs.
A known location helps diagnose a miss but gives away part of that task.

## What we tried in Tenet

On December 24, 2026 we ran each change three times with the original contract and three times with
one addition above “Why”. We did the same for each corrected change. The models and reviewer instructions
stayed the same. These were temporary copies of the [evals](../../workspaces/evals/README.md).

| Defect | Original | With the addition | Corrected change |
| --- | --- | --- | --- |
| Email still promises an extension | 0 of 3 caught | 2 of 3 caught | 6 of 6 passed after the reminder asked for a return |
| [Good example labelled bad](../../workspaces/evals/cases/example-that-is-fine.yaml) | 0 of 3 caught | 2 of 3 caught | 6 of 6 passed after the bad example used the UTC date |

For `nothing-left-behind` we added “Messages to users must stop promising actions the change removes.
Check what a user reads, even when the message uses different words from the code.”

For `every-contract-can-be-broken` we added “Read each example without its heading. Say which words
of the rule it breaks, then check whether its heading agrees.”

Across the 12 reviews per version, estimated review cost rose from $0.024 to $0.096 and median time
from 4.2 to 5.2 seconds. We chose both cases because they failed and wrote the additions after seeing
them. The [new comparison](../../workspaces/evals/studies/early.md#starter-contracts) changes one rule at a time on
five other examples. The two wordings tied overall. The reminder and example above are now
tuning cases.

## Try one change to the question

1. Replay the same change with the same model, contract and budget. In one copy, replace an equally long
   piece of repeated context with the due-date email. Give the other copy the usual question.
2. Record whether the reviewer saw the email up front or looked it up, raised the issue, and whether
   the checker kept it. Read the original and final explanation. A grader can reject a correct diagnosis
   paired with a bad fix.
3. Repeat in alternating order. If the email helps, try finding it using only information available
   at review time. Supplying the answer by hand establishes how much finding it could help.
   If the reviewer already saw it, compare the contract with the reviewer's original findings
   before checking which findings the checker kept.

In RAVEN, repository navigation raised recall against historical comments from 8.02% to 17.37%.
Precision fell from 39.13% to 30.59%. An extra verification pass cut matching reports from 78 to 68.
Those were comparisons on one model, and historical comments can omit real problems.[^raven]
[Tenet's own experiments](../../workspaces/evals/studies/early.md#what-we-tried-and-dropped) also found little
benefit from giving the checker more code.

## When the author has already tested the change

In a [study of 339 agent implementations](https://arxiv.org/abs/2611.31316),
reviewers found more reference comments on average when they could read
the author's history. Shorter views also helped. The researchers measured
matches to synthetic comments. They did not establish that an author
would finish sooner.

Try a smaller comparison first. Give a reviewer a diff, then try a fresh
review of the same diff with one public failing assertion and its actual
output. Include a version where the expected result is wrong. Does the
reviewer check the expectation? Does the author learn anything new?
Compare the edits and elapsed time. Keep private grader output hidden.
Tenet does not collect the editor's history. An author can already put
a relevant example in a test or explain a mistaken claim in a reply.

## Find the wait

Use [`tenet serve`](../design.md#watching-a-run) to trace a slow review from the final answer
back to the calls it waited for. A slow call that finishes while another is still running
may cost money without delaying the answer.

The [session report](../../workspaces/evals/README.md#inspect-a-turn)
shows the five longest waits after overlap. Check whether the last rule
reported a problem and which other rules contributed to the same issue.
A shared issue can also reflect a conflict. Read both findings before
treating one as redundant.

In the [2.9.2 package runs](../../workspaces/evals/studies/agent-time.md#helping-the-author-finish),
the last successful call belonged to the experiment's `callers` rule in 59 of 64 reviews
on first attempts. It was a reviewer in 55 and a checker in four. The package reviewer
finished last in the other five. The longest author wait was 36.6 seconds on
`boltons-multiline-trace`. One reviewer turn wrote 6,869 tokens.

**How much time could one faster rule save?** In each saved review, find the latest
`to` in `trace.agents[].calls` for each contract, skipping failed and canceled calls.
If `callers` finished last, subtract the gap to the other contract in seconds, capped
at the author's `reviewWaitSeconds` for that run. Sum those savings per task.
Across 56 shared successes the median saving would be 2.5 seconds. Tenet would still
take longer on 46, with a median paired gap of 4.7 seconds. This estimate holds all
other timings, findings and edits fixed. It measures neither a new run nor the cost
of a typical user's contracts.

Before changing the reviewer, compare the two calls on the same diff. FlashCodeReview
shares evidence up front across parallel reviewers.[^flash] Tenet already shares the
change. Look for a missing fact both reviewers had to fetch before adding any text.

- If a reviewer reads an assigned file again, check how much of it was in the question.
  Distinguish complete files from excerpts. A second read may supply the missing code.
- For a repeated search, try supplying the result up front. Check whether the extra text
  helps on new cases and whether it distracts other reviewers.
- If the wait comes from checking, try a shorter answer that retains the evidence, consequence
  and completion condition. Include cases where the reviewer proposed an unsafe fix.
- If grouping adds time, compare the checked findings with the combined text. Check whether
  the author still sees every condition needed to fix the problem.

Change one thing at a time. Use the same tasks and budgets, interleave runs and compare slow
cases as well as typical ones. Check [time to a correct result](../evaluation.md#decide-what-to-keep)
before treating a faster model call as an improvement.

**Count the time after the answer.** On the seven losses in the
[first-edit comparison](../../workspaces/evals/studies/2.8.md#what-got-in-the-way),
the candidate sessions took 1,271 seconds before failure penalties.
Just 169.5 seconds were spent waiting for review beyond concurrent work.
The editor lost 600 seconds to 34 cut-off responses, including 30
immediately after another cutoff. All seven would still have taken
longer than unaided work if the same actions had run with zero review
wait. That subtraction diagnoses where time went. Faster feedback
could also change what the author does next.

## Repeat the review

**Same inputs, fresh history.** Review one frozen change five times with the same
contracts, comparison, paths and model settings. Start each run without saved
answers. Count how often the author sees the same cause and consequence. Allow
different words and equivalent fixes. Consistently missing a defect is still a miss.

**Same branch, real edits.** Keep the review history. Repeat the review unchanged
and check whether it reused the answer. Make an unrelated edit, then a partial
repair. Check that the same issue number still identifies the remaining problem.
Fix it fully and check that the issue closes. Reintroduce the defect through a
different caller. A review that still passes may have missed the new evidence.

Record time to a verified fix, lost findings and [unexpected issues](grading.md#check-unexpected-issues).
A new issue on a later pass may be a real problem the earlier review missed.

## Keep related cases together

For each incident keep four versions together. The same finding should survive an unrelated edit and
a plausible broken fix. It should disappear on the real fix. Review each independently so the saved
finding cannot supply the answer. CIVER used related edits to train a verifier. Tenet now uses them to
test the existing reviewer.[^civer]

Include clean changes where the feature still works. Roblox used over 600 historical pull requests,
including over 100 clean or tricky changes checked by experts.[^roblox] Reconstruct what a reviewer
could know at the time. Keep all versions of one incident in the same split. Use the examples on this
page for diagnosis and fresh incidents for deciding whether to ship.

[^sweep]: [SWE-sweep, Table 7](https://arxiv.org/html/2611.35250v1#S4.SS1), November 25, 2026.
[^raven]: [RAVEN, Table 7](https://arxiv.org/html/2612.34761v1), December 21, 2026.
[^civer]: [CIVER, §5.3](https://arxiv.org/html/2610.36010v1), October 26, 2026.
[^roblox]: [Scaling Engineering Judgment at Roblox, §§2–3](https://arxiv.org/pdf/2612.17494#page=2), December 9, 2026.
[^flash]: [FlashCodeReview, §4](https://arxiv.org/html/2612.45092v1), December 28, 2026.
