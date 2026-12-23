---
name: tenet
description: Review a change against the contracts of its codebase before landing it, answer what the reviewers find, and write or edit contracts. Use before committing or opening a pull request in a repository that has a .contracts folder.
---

# Tenet

Run `tenet` when a piece of work is finished, and before you commit or open a pull request. Treat it like the test runner.

If the command is missing, install it with `mise use -g github:macromackie/tenet`. If the repository has no contracts yet and its owner
wants them, `tenet init` adds five to start from. Fill in the table in `every-file-has-a-home.md`.

1. **Before writing**, run `tenet rules <path>` for the places you are about to change. It is instant.
2. **Run `tenet`.** Give the command at least two minutes. Most runs take ten to thirty seconds.
3. **For each finding, decide which of these is true:**
   - It is right. Fix the cause, and whatever else has the same cause.
   - It is wrong or does not matter here. Say why, with the fact that shows it.
   - You cannot tell. Ask.
4. **Reply once for all of them**, in your own words, and Tenet reviews the code again in the same run:

       tenet reply "1 is fine because the queue already retries, see src/queue/worker.ts. 2 is fixed. What would settle 3?"

5. **Repeat until the exit code is 0.** Put the line that begins with `tenet` in the pull request, with the accepted reasons below it.

A reason is judged by a checker that has not seen the discussion. It has to say why the contract need not hold, so "it is only small" or
"later" will be refused. If you are refused twice, fix the code or ask the owner. Do not reword the reason a third time.

If the same reason holds for other code too, add the line Tenet suggests under "Exceptions" in the contract.

## Exit codes

| Code | Do |
| --- | --- |
| 0 | Land it |
| 1 | Fix it, explain it, or have the questions answered |
| 2 | Run it again if it was cut short. If nothing governs the change, carry on |

## Without a model key

Tenet writes `.tenet/questions.md`. Start a fresh subagent with the one sentence Tenet prints, and run the same command again when it is
done. Do not answer the questions yourself: you wrote the change.

## Writing a contract

A contract is one Markdown file in `.contracts/` with one rule. Write one when the owner states a rule, or when the same finding or review
comment has come up twice.

- The title is the rule, as a sentence that can be false: "Only the queue retries".
- One paragraph says what to do, so that someone who has never seen the code can follow it.
- `## Why` says what went wrong without it.
- `## Bad` shows real code that breaks it, in as many examples as it takes, each below one line that says what it shows. `## Good` shows
  the same job done right. These teach more than the paragraph.
- `## Exceptions` lists what the rule leaves alone.
- `applies` in the front matter is the narrowest path pattern that covers the rule.
- If a linter or a test can check it, use that and do not write a contract.

When a reviewer is wrong twice in the same way, change the contract's words or examples. `tenet serve` shows in a browser what each
agent looked up and said.
