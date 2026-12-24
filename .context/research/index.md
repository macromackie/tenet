# Investigating a review

Start with the [observed outcome](../evidence.md). Find the first place the result went
wrong before changing a contract, a prompt or a model.

| What happened? | What to check |
| --- | --- |
| The grader misjudged a visible issue | [Check the expected answer and the grader](grading.md) |
| The reviewer missed the problem | [Find out what evidence it saw](evidence.md) |
| A true finding disappeared or the checker accepted a weak reason | [Replay the checker's decision](grading.md#check-the-checker-separately) |
| The author got good advice and still made a bad edit | [Compare the actual repairs](repair.md) |
| The next change broke working behavior | [Trace the pair of changes](repair.md#trace-a-pair) |
| A review took too long | [Trace the wait](evidence.md#find-the-wait) |

These pages describe experiments. Use the [evaluation guide](../evaluation.md) to decide
what counts as an improvement and the [suite](../../workspaces/evals/README.md) to reproduce
the comparisons already available.
