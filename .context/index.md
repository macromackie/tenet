---
okf_version: "0.3"
title: Tenet
description: What makes a review useful, how Tenet works and how to tell whether it helped.
---

# What Tenet is for

Tenet reviews a diff against the repository owner's rules, written in plain
English as contracts. Our first test is whether an agent would choose to run
it on the next diff. Protect the author's time. Leave good work alone and
make a real problem quick to check and fix.

**Using Tenet?** Fix any slip you already understand. Run `tenet` on the
diff alongside the remaining checks. Reuse test results while the files
and inputs stay the same. Read the whole report, fix related problems
together and run `tenet` once for the batch. For a question, correction
or exception, use `tenet reply`. It checks the edits too. Finish when the
whole change passes and your checks agree. A pass covers only the
contracts and files reviewed.

**Changing Tenet?** [Convergence comes first](goals.md#convergence).
Make the first report easy to act on. [Prove design objections](principles.md#what-deserves-a-finding).
Clear a sound repair promptly. A late objection needs fresh evidence or a specific
miss. [Try clearer guidance](evaluation.md#how-to-iterate) before changing the core.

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
| Decide whether a change to Tenet is worth keeping | [Evaluation](evaluation.md) |
| Check what the experiments actually showed | [Evidence](evidence.md) |
| Investigate a miss, a false alarm or a failed repair | [Research](research/index.md) |

Keep these pages in step with the code. Describe experiments as experiments until their results justify a change.
