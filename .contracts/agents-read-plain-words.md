---
applies: "{README.md,AGENTS.md,.context/**,skills/**,src/{cli,question,coordinator,subagent}.ts}"
---

# Whoever reads it knows what to do next

Text that a person or an agent will read says what happened, what it means for them, and what they can do, in words that need
nothing else to be understood. One thing has one name everywhere: contract, change, finding, reviewer, checker, coordinator, reason.

## Why

An agent that has to work out what a message means tries things, and each try costs a minute.

## Bad

Names that only the person who wrote this knows:

    print(`E_LANE_STALE: ${lane.id} receipt mismatch`);

## Good

What happened, and what to do:

    print(`Not finished: ${contract.id}\nRun tenet again to continue.`);

## Exceptions

- The names of commands, files and settings, written as code.
- The three numbers on the summary line: size, copied and perplexity. The README explains them.
