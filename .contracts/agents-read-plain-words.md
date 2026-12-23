---
applies: "{README.md,AGENTS.md,.context/**,skills/**,src/{cli,question,coordinator,subagent}.ts}"
---

# Whoever reads it knows what to do next

Text that a person or an agent will read says what happened, what it means for them, and what they can do, in words that need
nothing else to be understood. One thing has one name everywhere: contract, change, finding, reviewer, reason.

## Allowed

- The names of commands, files and settings, written as code.
- The three numbers on the summary line: size, copied and perplexity. The README explains them.

## Breaks

    print(`E_LANE_STALE: ${lane.id} receipt mismatch`);

## Keeps

    print(`Not finished: ${contract.id}\nRun tenet again to continue.`);

## Why

An agent that has to work out what a message means tries things, and each try costs a minute.
