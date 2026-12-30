---
type: concept
title: Flows
description: How to finish a review, resolve a disagreement and test a rule.
---

# Flows

Every command except `--help` and `--version` needs a valid `OPENROUTER_API_KEY`
and a connection to OpenRouter.

## Finish a change

**Tenet checks the contracts while you test the behavior.** When the whole
diff passes and your checks agree, finish. A reply that clears the whole
diff counts. Skip a second manual review of the same rules.

1. **Start with the rule titles.** If you have none, run `tenet rules <path>`.
   Looking up either side of a rename includes both. Tenet reads the full
   contracts. Open one for a specific example or exception.
2. **Test what the caller gets.** Reuse an existing test if it covers the case.
   In the [mail example](../workspaces/web/site/start.html#review),
   `send` should reject on HTTP 503 and resolve on 200, each after one POST.
   Fix known failures. Leave a working diff alone.
3. **Run `tenet` as soon as the diff is ready.** It reviews the diff from the
   merge base with the main branch, including uncommitted work. Keep the
   diff unchanged while you run remaining checks. Reuse passing results while
   inputs match. If a question remains, write a temporary test outside the checkout.
4. **Read the whole report**, including `.tenet/issues.txt` if named. Check
   the comparison, paths and accepted reasons. Verify uncovered files yourself.
   Use `tenet rules <path>` to check one file's coverage. Bare `tenet rules` lists all contracts.
   If the review stopped early, fix the cause and resume with the printed
   command before editing. For an access denial, check the key, spending
   limit and model permissions first. If a limit blocks review, use an
   approved increase or ask the owner before waiting for a reset.

| Review exit | What to do |
| --- | --- |
| 0 | Finish required checks. If you reviewed only part of the diff, run `tenet` on the whole change. |
| 1 | Fix related issues together or [reply](#reply-and-recheck). |
| 2 | No verdict. Resume an interruption as directed. If no rule applies, check coverage and tell the owner. Retrying the same diff cannot add a rule. |

Isolate a failed assertion. The original code may stop earlier in the same test.
Use the request for behavior that should change and the original result for
behavior that should stay the same. Change the assertion only when evidence
disproves it. Ask the owner about disputed expectations. Fix real failures
even after a pass.

Further edits need review. After committing, compare the summary’s tree ID
with the start of `git rev-parse HEAD^{tree}`. If they differ, review the
committed change. Include the summary and accepted reasons in the pull request,
especially those Tenet could not verify.

### When several agents contribute

Have one agent assemble the edits and run `tenet` on the result. Others
can test a caller, try a failure partway through a write or reopen saved
data. A pass on each part tells you little about what happens together.

Share the summary, accepted reasons and checks. In `since main@1b96c24`,
`1b96c24` identifies the merge base. A rebase can change that commit even if
`main` and the resulting tree look the same. Recheck if the base, scope or tree changed.
Keep test results while their inputs match. Combine related fixes before
the next run. Reserve `--all` for an audit of existing code.

## Reply and recheck

Compare “Done when” with the request and contract. Reproduce the failure
and check the closest case that should still work. For a design rule,
locate the decision. Would a fix there reach every caller that must agree?

In the mail example, removing the sender’s retry loop stops the extra requests.
Swallowing the error would lose the job. Test the queue too. It should report
failure after three 503s and stop after two requests if the second succeeds.

Fix related failures together. Run `tenet` once alongside the original test
and the cases you just checked. For a question, correction or exception, use
`tenet reply` instead. It checks edits too.

    tenet reply "I removed the loop. Where do failed jobs retry now?"

Use the issue numbers for corrections and exceptions. You can address several
in one reply. Give the fact or owner decision that settles each one and where
it applies. The report shows the latest decision for each open finding.
“Refused” means the finding stands. “Narrowed” means part of it still stands.
Follow the revised “Done when”. If only HTTP errors trigger retries, fix
those and keep the test showing that connection failures reach the queue.

A reply uses the last review’s paths and comparison on this branch.
After `tenet src/mail`, it reviews changes in that folder. After
`tenet --all src/mail`, it reviews the whole folder. `--all` has separate
history. Return to `tenet` for the branch diff. Issues outside the selected
paths stay open. If a contract stops covering an open issue on a selected file,
restore coverage so Tenet can check it.

## When to pause

Resume interrupted reviews before judging a new objection. Check what the edit
broke, which assumption changed or what the earlier review missed. If there’s a
real problem, test the new case alongside the one the last repair protected.

If advice conflicts with a test or earlier review, try the same input. Keep a
working fix and its test unless the request, prior behavior or owner decision
disproves them. Reply once with the rule and observed result.

    tenet reply "2 asks for the original name. Both views stop at the empty label and show a blank name. Which rule requires a fallback?"

If nothing new changes the decision, **leave that issue open**. Show the owner
the evidence, what you tried and the decision you need. Continue independent work.

## Change a rule

Start with a decision the owner wants applied to future changes. Put the
[promise in the title](principles.md#what-belongs-in-tenet). Show a violation
and the nearest safe case. Limit `applies` to files that can break the rule.
Check the scope with `tenet rules <path>`.

A contract can refer to a local spec or public test. For example, require old
download links to follow the current `[membership policy](../docs/access.md)`.
If reviewers keep raising impossible cases, link the part that
[defines supported inputs](research/interruptions.md#which-inputs-count).
Reviewers and checkers can see excerpts from the snapshot. Tenet skips remote
links. A filename like `REQUEST.md` has no special authority. A pass covers
only what the owner asked the contracts to check.

Tenet uses the new wording, lists contract changes and explains when a finding
closes because its rule went away. Check for conflicting or duplicate rules.
The starter contract `every-contract-can-be-broken` checks the scope, examples
and clarity of each rule. Use `tenet --all .contracts` to review existing rules
in that folder.

## Learn from a problem that got through

Find the change that introduced the problem and the review or fix that explains
why it matters. Use a type, test or linter if it catches the mistake reliably.
Otherwise check whether an existing rule needs a clearer example or a narrower
exception. A one-off mistake may need only a fix.

Try the rule on two changes that touch the same responsibility. In the mail
example, adding retries to the sender should trigger a finding. Adjusting the
queue’s retry schedule should pass. Substitute your commit IDs for the two placeholders.

    tenet eval only-the-queue-retries --on <sender-retry-commit>
    tenet eval only-the-queue-retries --on <queue-schedule-commit>

Aim for the right finding in all three readings of the violation and none about
retries on the safe change. Compare with the other contracts or, for an edit,
with the old wording. Inspect the examples and findings on other recent changes.
Report missing evidence if you have no suitable comparison.

Exit 0 means the measurement finished. On exit 2, follow the message to resume
or check whether the commit touches a file the rule covers. See
[write-contracts](../skills/write-contracts/SKILL.md) for interpreting the results.

## Improve what is already there

Use `tenet --all src/mail` to review the code as it stands. The [reshape skill](../skills/reshape/SKILL.md)
compares designs before planning a migration.

## Start in a new repository

`tenet init` adds six starter contracts without replacing existing files. Keep the rules that fit.
Optionally add a table of real modules and their jobs to `every-file-has-a-home.md`.
