---
name: write-contracts
description: Write or improve a contract, and show with `tenet eval` that it catches the problem it was written for without adding noise. Use when a problem got past Tenet, when the owner states a rule, when the same review comment comes up twice, or when a contract keeps being wrong.
---

# Write contracts

A contract is one Markdown file in `.contracts/` with one rule the owner wants reviewers to apply.
Write it so a stranger can tell what would break the rule and what should still pass.

The Tenet commands below require `OPENROUTER_API_KEY` and a connection to OpenRouter.

## 1. Find a change that should have been caught

Find a commit that introduced the problem. Without one, you can still write the rule and try its examples.

- `git log -S '<a piece of the bad code>' --oneline -- <path>` lists the commits that added or removed those words. `git blame` works too.
- When something is missing, for example a clean-up step, look for the commit that added the code which should have had it.
- If the pull request was merged with a merge commit, use that one. Its change is everything the pull request brought in.

Name the operation, what the change broke and what should have happened. For a design rule, point to a
responsibility the owner assigned or an existing decision that now needs two edits. Check whether the
callers actually need the same behavior. A future feature you can imagine gives no reason to block a change.

## 2. Decide where the rule belongs

1. If a type, linter or test can catch it reliably, use that.
2. If a contract already covers it, check its wording, examples and paths. Correct the part that misled the reviewer.
3. If the owner wants the same judgment elsewhere, write a contract.
4. For a one-off mistake, fix the bug. For a one-off exception, use `tenet reply` and state its limits.

To cover behavior, use an ordinary contract. State what the owner requires across callers.
You can link to the specification or public tests the owner chose, for example
`[branch access](../docs/access.md)`. Use paths relative to the contract. Tenet can show the reviewer
and checker excerpts from the snapshot as evidence. It never fetches remote links. A filename alone
cannot make a request a rule. For a one-off request, capture the example in a test.

## 3. Write it

- **The title** is one rule code can break. For example, “A grant ends when the thing it was for ends”.
- **The first paragraph** names the operations the rule covers and what to do.
- **`## Why`** gives the consequence if the rule itself leaves it out.
- **`## Bad`** shows code that breaks it, below a line that says what it shows. Two or three different ways to break it teach more than one.
- **`## Good`** shows the same job done right.
- **`## Exceptions`** lists what the rule leaves alone.
- **`applies`** is a path pattern for the files where the rule can be broken, and no others. Check it with `tenet rules <path>`.

Follow one case through each route, even if the first works. Include earlier state when it matters.
For example, closing a library branch ends staff access to its records. Can a staff member still use
an export link issued before closure? Show what should still work too, such as access granted by
another branch. If a staged migration is valid, show how it keeps existing callers working and when
the old path can go.

One starter contract, `every-contract-can-be-broken`, checks the rules themselves.
Run `tenet` to catch vague wording, unrelated rules on one page or paths that cover too much.

## 4. Measure it

    tenet eval a-grant-ends-with-its-subject --on a73db06

`tenet eval` leaves the code alone. Exit 0 means the measurements finished.
Read the results to decide whether the rule helped.

- A reader who has not been told which is which sorts your examples into those that break the rule and those that keep it.
- The reviewers read the change you named three times. Compare what the new rule caught against what
  other contracts caught. When editing a rule, compare its old and new wording.
- Up to eight other recent changes to files it governs are read once each. You see everything it says about them.

## 5. Read the result, and change one thing

| You see | Do |
| --- | --- |
| Found 3 of 3, and 0 of 3 without it | Verify the diagnosis, then inspect the other changes |
| Found 3 of 3, and 3 of 3 without it | Check what already caught it. Avoid a duplicate rule |
| Found 1 or 2 of 3 | Inspect the missed readings. If the rule is ambiguous, clarify it or add a `## Bad` example |
| Found 0 of 3 | Check whether the wording covers the problem and the reviewer could see the evidence |
| “Governs no file” | Check the commit and `applies` before widening the pattern |
| A reader misclassifies an example | Read it without the heading. Correct the example or clarify the rule |
| A real problem in another change | Tell the owner how to reproduce it |
| A false alarm | Check the evidence. Clarify any missing exception or fix the path pattern |
| Repeated findings nobody would act on | Check with the owner whether the rule asks for too much |

Run the same command again after each edit. `tenet serve` shows what each reviewer looked at and said.

## 6. Stop

Aim for three catches in three readings, clear examples and findings the owner would act on.
If the rule fits only the original incident, try it on another. If a reviewer lacks evidence or the owner
needs to decide a tradeoff, say what you tried and what remains uncertain.

Fix the bug itself if still present, then [review the whole change](../tenet/SKILL.md). In the pull
request, give the incident, results with and without your rule, and findings on other changes.

## Look after the ones you have

- For a recurring false alarm, use `--on` with the change that triggered it. Check that the report
  no longer shows that finding. Try a known violation too and check that it still appears.
- `tenet --all .contracts` reviews every contract as it stands.
- Delete a contract when a check has taken over its rule, or when nobody would act on what it finds.
