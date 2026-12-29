---
applies: "**/.contracts/*.md"
---

# Write one rule a change can break

Give a newcomer enough context to judge the change. Say what goes wrong in the rule or under
`## Why`. Put independent decisions in separate files.

Read each example without its heading. Try an input and check the exceptions.
Every `## Bad` example must break the rule. Every `## Good` example must follow it.

Use `applies` to cover exactly the files that can break the rule.
If a linter, type or test can enforce the rule, use it.

## Why

A vague rule makes reviewers guess. They can flag working code or miss the bug you meant to catch.

## Bad

Reviewers have to guess what “clean” means.

    # Code is clean and easy to maintain

Access and logging can change independently.

    # Handlers check access, and every error is logged

Only the original authors know what they agreed to.

    Lane receipts are settled before the drain, as we agreed.

The rule says “Only the queue retries”. This sender already follows it.

    ## Bad

        await send(mail, { timeout: 5_000 });

This pattern makes a rule about migrations apply to every file.

    applies: "**/*"

The linter can check this.

    # Imports are sorted

## Good

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    The sender tries once and reports failures to the queue.

    ## Why

    Three attempts in each layer can send nine requests for one job.

    ## Bad

        await retry(() => send(mail));

## Exceptions

- A single rule can take several sentences, a list or a table.
- A project-wide naming rule can cover every source file.
- An example can rely on context given just above it.
- A rule can document an automated check if `Proven by` names it.
