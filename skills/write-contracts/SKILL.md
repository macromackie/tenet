---
name: write-contracts
description: Turn a recurring review comment, missed bug or owner decision into a contract. Use tenet eval to check what it catches and whether it flags good changes.
---

# Write contracts

Start with one decision people keep explaining in this repository. What would you ask a teammate
to change, and what similar change would you approve?

The Tenet commands below need a valid `OPENROUTER_API_KEY` and a connection to OpenRouter.

## Find the decision

Read the review or fix. Check which callers need the same behavior. For a design rule, name who owns the decision
or show where one policy already needs two edits. Speculation about a future feature can wait.

- If a type, linter or test catches the mistake reliably, use it.
- For a one-off mistake, fix the code. For a one-off exception, use `tenet reply` and give its limits.
- Use the supplied rule titles or run `tenet rules <path>`. If a title looks relevant, open the listed file.
  If it covers this decision, clarify it. Add a rule only for a decision the owner wants repeated.

Find the commit that **introduced** the problem. For a missing step, look for the change that
first needed it. Tenet compares a merge commit with its first parent.

    git log -S 'retry(' --oneline -- src/mail

## Write the rule

Use one Markdown file per decision. State it in the title so an agent reading
`tenet rules` knows what to preserve. Save this example in `.contracts/only-the-queue-retries.md`.

    ---
    applies: src/{mail,queue}/**
    ---

    # Only the queue retries

    The sender makes one attempt and reports failures to the queue.
    Three attempts in each layer can send nine requests for one job.

    ## Bad

        await retry(() => send(message));

    ## Good

        await send(message);

- **Scope.** Match only files where the rule can break. Patterns start at the directory containing
  `.contracts/`. Check an affected path and a neighboring path with `tenet rules <path>`.
- **Wording.** Explain what goes wrong. Put a longer explanation under `## Why`.
  Name recurring exceptions under `## Exceptions`. For a migration, say which old callers may stay
  and when the old path can go.
- **Examples.** Include a real violation under `## Bad`. Use `## Good` for the closest safe case.
  Add another example only if it settles a different question. Here, catching and ignoring a
  failure also breaks the rule. The queue would never know to retry.

Link to a local spec or test the owner chose, such as `[delivery policy](../docs/mail.md)`.
Tenet can show reviewers and checkers excerpts from the snapshot. It skips remote links.
The contract says which behavior the owner requires. A filename alone cannot make a request a rule.

## Try both changes

    tenet eval only-the-queue-retries --on <commit>

Use the commit that broke the rule. Then try a similar change in scope that should
pass, such as moving retries into the queue. Without a commit, omit `--on` and say what remains untested.

- **Examples.** A reader sorts them without seeing the headings. If it gets one wrong, read it
  without its heading and clarify the missing context.
- **Known violation.** Look for the right diagnosis in all three readings. Compare with the other
  contracts, or with the previous wording for an edit. If the other contracts already catch the
  same problem every time, check whether the new rule adds anything.
- **Safe change.** The rule should leave it alone. Inspect findings on up to eight other recent
  changes too. Report real problems. For false alarms, check the scope and exceptions.

Exit 0 means the measurement finished. On exit 2, follow the message. If the contract covers
no file in the commit, check the commit and `applies` before widening it. Use `tenet serve` to see
what reviewers read. Change one thing at a time and rerun the affected comparison.

## Finish

Check for conflicting or redundant rules. If the rule fits only the original incident, try another
before generalizing it. Fix the original bug if it remains. [Review the whole diff](../tenet/SKILL.md).
Include the incident, comparison, other findings and any uncertainties in the pull request.

To investigate a recurring false alarm, start with that commit and confirm the rule still catches
a violation. Use `tenet --all .contracts` to review existing rules in that folder. Retire a rule when
another check covers it or nobody would act on its findings.
