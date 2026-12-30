# Investigating a review

Start with the [observed outcome](../evidence.md). Find the first place the result went
wrong before changing a contract, a prompt or a model.

| What happened? | What to check |
| --- | --- |
| The grader misjudged a visible issue | [Check the expected answer and the grader](grading.md) |
| The finding is hard to act on | [Check the wording and the example](diagnostics.md) |
| Authors disagree before seeing the review | [Replay the opening tests](interruptions.md#did-the-authors-test-the-same-thing) |
| A faulty change passed | [Check the rule and the evidence](evidence.md#check-the-rule-first) |
| Reviews disagree | [Separate fresh reviews from changes on one branch](evidence.md#repeat-the-review) |
| An objection returns after a reply | [Check the earlier decision and its premise](interruptions.md#what-justifies-a-reversal) |
| The expected answers missed an issue | [Check whether it warrants a fix](grading.md#check-unexpected-issues) |
| A true finding disappeared or the checker accepted a weak reason | [Replay the checker's decision](grading.md#check-the-checker-separately) |
| The author got good advice and still made a bad edit | [Compare the actual repairs](repair.md) |
| The next change broke working behavior | [Compare the starting code and earlier checks](repair.md#compare-the-next-change) |
| The reviewer missed an unchanged caller or reread the diff | [Test what to show first](selection.md) |
| A review took too long | [Trace the wait](evidence.md#find-the-wait) |
| A working diff took longer or got worse | [Compare the rule, reply and waiting time](interruptions.md) |
| A repair handles one example and breaks a similar case | [Vary what happens between two calls](next-case.md) |

These pages describe experiments. Use the [evaluation guide](../evaluation.md) to decide
what counts as an improvement and the [suite](../../workspaces/evals/README.md) to reproduce
the comparisons already available.
