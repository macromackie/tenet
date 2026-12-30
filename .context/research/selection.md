---
type: benchmark
title: What should a reviewer see first?
description: Distinguish missing source, a poor choice of lines and an incorrect judgment.
generated: { by: codex/gpt-6, at: "2026-12-30T06:00:00Z" }
sources:
  - id: questions
    resource: https://docs.typesafe.ai/patterns/fan-out
  - id: score
    resource: https://docs.typesafe.ai/primitives/score
  - id: retrieval
    resource: https://arxiv.org/pdf/2612.22833
  - id: clef
    resource: https://openrouter.ai/cloudflare/clef-2/
  - id: clairic
    resource: https://blog.cloudflare.com/clairic-extraction-model/
---

# What should a reviewer see first?

A change [removes loan extensions](../../workspaces/evals/cases/no-more-extensions.yaml).
An unchanged [reminder](../../workspaces/evals/repository/src/mail/messages.ts#L33)
still promises borrowers more time. Three experiments tell us where to intervene.

1. **Show the line.** Hold the diff and rule fixed. Give one reviewer the
   location and another the exact source. Also try a nearby, irrelevant
   template and a reminder asking for the tool back. If the right text
   makes no difference, investigate the [rule or judgment](evidence.md).
2. **Find it without the answer.** Look up changed symbols, callers and
   route fragments in the frozen tree. Record whether the line reached
   the candidate list and whether it reached the reviewer. Try a reminder
   that says “Renew online” without the old URL. No ranking of unrelated
   functions can recover that sentence.
3. **Measure the result.** Did the reviewer catch the broken promise,
   leave valid rebooking alone and finish sooner? If the checker rejects
   the finding, replay the same claim and rebuttal separately. A shorter
   search that leads to the same missed issue saves the author nothing.

In the [live comparisons](../../workspaces/evals/studies/focus.md), a
simple search and Jev both helped with the original reminder. On large
changes many reviewers reread **assigned** code. There, first compare a
line number with the same lines shown cleanly after the edit. Measure
how long the last reviewer took and how much of that time the author
actually spent waiting.

[Linking the request](../../workspaces/evals/studies/ready.md#what-reached-the-author)
saved four lookups but added a median 1.95 s across 32 paired reviews.
An example of rollback helped one reviewer name a second issue that
other reviewers already caught. Check the complete report before
spending more of every review on an extra hint.

Ranking prose helped find an indirect promise in the loan reminder.
The result didn't carry over to [six real changes](../../workspaces/evals/studies/focus.md#unchanged-documentation).
Jev found the original defect in eight of twelve reviews. Ordinary
review and word overlap each found nine. The results include two
attempts per draft. Even supplying the chosen passage directly gave
nine catches.

Keep ranking out of routine review. Revisit it when a specific missing
passage repeatedly changes the verdict on unrelated diffs. Hold the
public request, rule, tools and document pool fixed. Look for another
valid passage when the selected example differs from the one expected.

## When to try a decision model

If good excerpts compete for space, ask about them together. [Jev](https://docs.typesafe.ai/patterns/fan-out)
can answer parallel questions on shared input. Use [ordered scores](https://docs.typesafe.ai/primitives/score)
so a guard disproving an objection can rank as highly as a failing caller.
[BlitzRank++](https://arxiv.org/pdf/2612.22833#page=5) found this more
effective than yes/no questions or selecting one winner in passage
retrieval. A code reviewer still has to reach the right conclusion.

Compare the same excerpts in reverse order and with a second model
such as [Clef 2](https://openrouter.ai/cloudflare/clef-2/). Count ties,
missed deadlines and empty results. A second round needs new evidence,
such as the body behind a declaration. Charge both network waits against
one request over the same material. [Clairic](https://blog.cloudflare.com/clairic-extraction-model/)
locates text in an input. Try it if identifying a passage in a long
document is the hard part. Source ranges already carry line numbers.

Keep the rule, assigned files, shared prompt, tools and independent
checker intact. An optional hint can arrive too late or be wrong.
The reviewer must still be able to find the answer. Keep experiments
out of the CLI until [fresh comparisons](../evaluation.md#decide-what-to-keep)
show better repairs or less waiting.
