---
applies: "{README.md,AGENTS.md,.context/**,skills/**,workspaces/cli/src/{cli,question,coordinator}.ts}"
---

# Tell the reader what happened and what to do next

Give people and agents enough context to act on the message alone.
Use contract, change, finding, reviewer, checker, coordinator and reason consistently.
An issue groups findings that share one fix and one reply number.

Flag wording only when you can show what the reader would misunderstand or do wrong.

## Why

If a review covered an older snapshot, saying the current files passed could lead someone to merge unchecked edits.

## Bad

    print(`E_LANE_STALE: ${lane.id} receipt mismatch`);

## Good

    print(`Not finished: ${contract.id}\nRun tenet again to continue.`);

## Exceptions

- A synonym, abbreviation or difference in tone when the reader would understand and do the same thing.
- The names of commands, files and settings, written as code.
- The trace uses the technical name perplexity and explains what it measures.
