---
applies: "{README.md,AGENTS.md,.context/**,skills/**,workspaces/cli/src/{cli,question,coordinator,subagent}.ts}"
---

# Whoever reads it knows what to do next

Text that a person or an agent will read says what happened, what it means for them, and what they can do, in words that need
nothing else to be understood. One thing has one name everywhere: contract, change, finding, reviewer, checker, coordinator, reason.
An issue is the group of findings that share one fix and one reply number.

For a wording finding, show the specific wrong action or misunderstanding the text would cause. For example, promising
that a check covers the current files when it covers an older snapshot could lead someone to merge unchecked work.

## Why

An agent that has to work out what a message means tries things, and each try costs a minute.

## Bad

Names that only the person who wrote this knows:

    print(`E_LANE_STALE: ${lane.id} receipt mismatch`);

## Good

What happened, and what to do:

    print(`Not finished: ${contract.id}\nRun tenet again to continue.`);

## Exceptions

- A synonym, abbreviation or difference in tone when the reader would understand and do the same thing.
- The names of commands, files and settings, written as code.
- The trace uses the technical name perplexity and explains what it measures.
