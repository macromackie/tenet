---
okf_version: "0.3"
title: Tenet
description: What makes a review useful, how Tenet works and how to tell whether it helped.
---

# What Tenet is for

Tenet reviews a diff against the repository owner's rules, written in plain
English as contracts. The goal is to help agents finish sooner without
sacrificing quality.

**Using Tenet?** Start with the rule titles. Check the result the caller
needs. Reuse existing tests and leave a working diff alone.
Run `tenet` on the ready diff alongside remaining checks. Read
the report and verify uncovered files. With multiple agents,
[review the assembled diff once](flows.md#when-several-agents-contribute).
[Finish when the whole change passes and your checks agree](flows.md#finish-a-change).
If they disagree, [check the evidence](flows.md#when-to-pause) before undoing a fix.

**Changing Tenet?** [Keep the core stable](principles.md#what-belongs-in-tenet).
Try a clearer rule or a shorter author workflow. [Prove design objections](principles.md#what-deserves-a-finding)
and [clear a sound repair promptly](goals.md#convergence).
[Compare the candidate with the current release](evaluation.md#decide-what-to-keep)
on a [real PR draft and its correction](evaluation.md#compare-the-same-draft).
Use [unaided Sol High](evaluation.md#compare-the-whole-workflow) to measure
long-term progress.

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
