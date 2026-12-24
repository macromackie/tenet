---
name: tenet
description: Review a change against the contracts of its codebase before landing it, and answer what the reviewers find. Use before committing or opening a pull request in a repository that has a .contracts folder.
---

# Tenet

Run `tenet` when a piece of work is finished, and before you commit or open a pull request. Treat it like the test runner.

If the command is missing, install it with `mise use -g github:macromackie/tenet`. If the repository has no contracts yet and its owner
wants them, `tenet init` adds six to start from. Fill in the table in `every-file-has-a-home.md`.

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

## When a contract is missing or wrong

A problem that got past Tenet, a rule that the owner states, or a review comment that comes up twice usually means that a contract is missing.
A reviewer that is wrong twice in the same way means that its contract needs other words. The
[write-contracts](../write-contracts/SKILL.md) skill has the steps. `tenet eval <contract> --on <commit>` shows whether a contract catches
what it was written for, and what else it says.

`tenet serve` shows in a browser what each agent looked up and said.
