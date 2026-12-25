---
okf_version: "0.3"
title: Tenet
description: What makes a review useful, how Tenet works and how to tell whether it helped.
---

# What Tenet is for

Tenet helps an author finish a correct change and leave the next change easier to make.
The owner chooses the rules. The author records them in plain English as contracts.
Tenet checks the change against those contracts. The author chooses the design and
checks that it solves the original request.

Run `tenet` on the diff. Read the full report, fix related problems together and test
the result. Run `tenet` again, or use `tenet reply` to explain exceptions and check
the edits in one run. Tenet checks the repair in the context of the whole selected
diff. Take unresolved tradeoffs to the owner.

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
