---
type: strategy
title: Principles
description: How to decide what belongs in Tenet and what to do when good aims compete.
---

# Principles

## What deserves a finding?

1. **The contract supplies the rule.** Code selects files, counts things and gathers evidence.
   A reviewer must connect the change to a rule the owner chose. A size limit, a score or
   a preference for familiar code cannot make that decision. A task can ask for behavior
   no contract covers. Check the task separately even when every contract passes.
2. **Judge the direction of the change.** Point to something the change makes worse.
   A better design may replace an old convention. Allow a migration that moves real work,
   protects existing callers and gives the old path a clear end. Use `tenet --all` when
   the job is to examine existing code.
3. **Explain the consequence.** Say who does what and what goes wrong. For a design problem,
   name the next edit that would go wrong and where. If the evidence supports two reasonable
   designs and both keep the contract, leave the choice to the author.

## What does the author need?

4. **Give one clear answer.** Combine findings that the same edit settles. Show the relevant
   line, the consequence and a testable outcome under “Done when”. Keep any ordering or
   behavior the fix depends on. When a short example explains the failure, give the author
   [one they can try](research/repair.md#compare-the-advice). Leave the implementation open.
5. **Make the limits visible.** Set `OPENROUTER_API_KEY` to an OpenRouter API key for an
   independent checker to challenge findings and proposed fixes. Without it, label the
   fresh agent's findings unconfirmed. A pass covers the reviewed snapshot, paths and
   comparison. It requires at least one contract and no unanswered questions. Name
   uncovered files.
6. **Keep an issue open until its findings are settled.** A reviewer can confirm a fix.
   A checker can accept the author's reason for an exception. If the file leaves the
   change or the contract disappears, explain why the finding closed. Repeating or
   narrowing the review cannot clear a finding.
7. **Give reasons a fair hearing.** The coordinator handles the conversation. A fresh checker
   can refuse a reason when the code contradicts it or it fails to explain the exception.
   Show accepted reasons in the summary and flag facts the checker could not verify.

## What belongs in Tenet?

8. **Keep the smallest system that does the job.** Git owns snapshots and searches.
   [Pi](https://github.com/earendil-works/pi) runs the agents. Types, tests and linters handle
   what they can decide reliably. Keep experiments in the [evaluation suite](../workspaces/evals/README.md).
   A new option, agent or abstraction needs a real job that the simpler design cannot do.
9. **Fix the source of the mistake.** Reproduce the failure. Use the code and the owner's rule
   to decide what the reviewer should have concluded. Then examine the contract, the
   evidence the reviewer saw, the question and the model.
   Fix the part that failed. Add code only when the simpler remedies fall short.
   Try the fix on a different incident and on a change that should pass.
