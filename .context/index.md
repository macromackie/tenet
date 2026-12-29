---
okf_version: "0.3"
title: Tenet
description: What makes a review useful, how Tenet works and how to tell whether it helped.
---

# What Tenet is for

Tenet reviews a diff against the repository owner's rules, written in plain
English as contracts. The goal is to help agents finish sooner without
sacrificing quality. Leave good work alone. Make a real problem quick to
check and fix.

**Using Tenet?** Start `tenet` as soon as the diff is ready. Run remaining
checks alongside it. Write temporary tests outside the checkout. Read the
whole report. Fix related problems together and run `tenet` once for the batch.
For a question, correction or exception, use `tenet reply`. It checks edits too.
If advice conflicts, [check the evidence](flows.md#when-to-pause) before
undoing a fix or changing a test.
[Finish when the whole change passes and your checks agree](flows.md#finish-a-change).
A pass covers only the contracts and files reviewed.

**Changing Tenet?** [Protect the author's time](goals.md#convergence).
Keep the [example and expected result](principles.md#what-does-the-author-need)
intact from the first report through recheck. [Prove design objections](principles.md#what-deserves-a-finding).
Clear a sound repair promptly. A reversal needs evidence that addresses
the earlier decision. [Keep the core stable](principles.md#what-belongs-in-tenet).
Test a specific fix on the [same starting diff](evaluation.md#compare-the-same-draft).
To measure whether adopting Tenet saves time, [start before the first edit](evaluation.md).
Compare the same strong author working unaided and with the contracts,
skill and live reviews. Judge both submissions against the same checks.

Every command except `tenet --help` and `tenet --version` requires a valid
`OPENROUTER_API_KEY` and a connection to OpenRouter.

| If you want to… | Start here |
| --- | --- |
| Decide what Tenet should get better at | [Goals](goals.md) |
| Settle a tradeoff in Tenet itself | [Principles](principles.md) |
| Run a review, answer an issue or improve a contract | [Flows](flows.md) |
| Decide when to stop editing a disputed issue | [When to pause](flows.md#when-to-pause) |
| Understand why an issue can return | [What is remembered](design.md#what-is-remembered) |
| Understand a review or find the code behind it | [Design](design.md) |
| Change the website or the run viewer | [Website and UI](website.md) |
| Decide whether a change to Tenet is worth keeping | [Evaluation](evaluation.md) |
| Check what the experiments actually showed | [Evidence](evidence.md) |
| Investigate a miss, a false alarm or a failed repair | [Research](research/index.md) |

Keep these pages in step with the code. Describe experiments as experiments until their results justify a change.
