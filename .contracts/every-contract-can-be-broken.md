---
applies: "**/.contracts/*.md"
---

# Every contract is one rule that can be broken

State one rule that a change can break. Name the consequence in the rule or under "Why". Someone new to the codebase
must be able to judge the change from the page. Put independent decisions on separate pages.

Read each example without its heading. Try an input that tests the rule and check the exceptions.
Every "Bad" example must break the rule and every "Good" example must keep it.
`applies` covers the files where the rule can be broken and leaves out the rest.
Leave rules that a linter, a type or a test can enforce to those checks.

## Why

A reviewer has only this page and the code. Where the page is vague the reviewer guesses, and every wrong guess is a finding
that wastes someone's time or a problem that nobody hears about.

## Bad

A wish. No change can be shown to break it, so each reviewer reports what it happens to dislike:

    # Code is clean and easy to maintain

Two rules on one page. A reviewer looks for the first and forgets the second:

    # Handlers check access, and every error is logged

Words that only the people who wrote it understand:

    Lane receipts are settled before the drain, as we agreed.

The title is "Only the queue retries", and the code under "Bad" makes one attempt, as it should:

    ## Bad

        await send(mail, { timeout: 5_000 });

A pattern that is wider than the rule, which is about migrations:

    applies: "**/*"

A rule that the linter or the type checker already has a setting for:

    # Imports are sorted

## Good

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    The queue decides whether a failed job runs again. Everything it calls makes one attempt and reports what happened.

    ## Why

    Two retry loops can send a message nine times.

    ## Bad

    A loop around the call:

        for (let attempt = 0; attempt < 3; attempt++) await send(mail);

## Exceptions

- One rule may need several sentences, and a list or a table of what it covers.
- A rule about any code at all, such as how to name things, applies to all code.
- An example may lean on code that it describes in a line above it.
- A rule that a check covers, when "Proven by" names the check.
