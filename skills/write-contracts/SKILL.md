---
name: write-contracts
description: Write or improve a contract, and show with `tenet eval` that it catches the problem it was written for without adding noise. Use when a problem got past Tenet, when the owner states a rule, when the same review comment comes up twice, or when a contract keeps being wrong.
---

# Write contracts

A contract is one Markdown file in `.contracts/` with one rule. Each reviewer sees only its own contract and the code, so a vague contract gives
wrong findings on every change from then on. You write it. Tenet tells you what it does.

## 1. Find a change that should have been caught

You need one commit that landed with the problem in it. Without one you can still write the rule, but you cannot show that it works.

- `git log -S '<a piece of the bad code>' --oneline -- <path>` lists the commits that added or removed those words. `git blame` works too.
- When something is missing, for example a clean-up step, look for the commit that added the code which should have had it.
- If the pull request was merged with a merge commit, use that one. Its change is everything the pull request brought in.

Then say in one sentence what the author should have done, and why. Ask the owner if you do not know. That sentence is the rule.

## 2. Decide where the rule belongs

Take the first line that fits:

1. A type, a linter or a test can catch it. Add that. It is quicker, costs nothing and never changes its mind.
2. A contract already says so. Reword that one (step 3), because a second one would repeat it.
3. It takes judgement, and it could happen again somewhere else. Write a contract.
4. It was a slip that no rule would have stopped. Fix the bug and write nothing.

## 3. Write it

- **The title** is the rule, as a sentence that code can make false: "A grant ends when the thing it was for ends".
- **The first paragraph** says what to do, so that someone who has never seen the code can follow it. Name the things it is about. A list is
  read as complete, so a kind of thing that is not on it is not looked for.
- **`## Why`** says what went wrong without it.
- **`## Bad`** shows code that breaks it, below a line that says what it shows. Two or three different ways to break it teach more than one.
- **`## Good`** shows the same job done right.
- **`## Exceptions`** lists what the rule leaves alone.
- **`applies`** is a path pattern for the files where the rule can be broken, and no others. Check it with `tenet rules <path>`.

Write about the kind of mistake, and not about this bug. A contract that names the function from the bug catches that bug and nothing else. Real
code is a good example, but take one place out of several.

Run `tenet`. `every-contract-can-be-broken`, which `tenet init` adds, governs contracts themselves and says when one is vague, holds
two rules or covers too much.

## 4. Measure it

    tenet eval a-grant-ends-with-its-subject --on a73db06

Tenet asks three things, and changes nothing. The first time takes up to a minute, and after that only what you reworded is asked again.

- A reader who has not been told which is which sorts your examples into those that break the rule and those that keep it.
- The change you named is read three times by all the contracts that govern it, so you see what is found with yours and without it. If
  the contract is not new in your change, "without it" is the wording before your edit.
- The last eight other changes to files it governs are read once each. You see everything it says about them.

## 5. Read the result, and change one thing

| You see | Do |
| --- | --- |
| Found 3 of 3, and 0 of 3 without it | It works. Look at the other changes |
| Found 3 of 3, and 3 of 3 without it | Another contract already catches this. Delete yours, or find out why the problem still got through |
| Found 1 or 2 of 3 | The rule leaves room to doubt. Say it more directly, or show this way of breaking it under "Bad" |
| Found 0 of 3 | Read the contract as a stranger would. Often it names the wrong thing, or a list in it leaves this out |
| "Governs no file" | `applies` is too narrow |
| An example is taken for the opposite | The rule's own words do not cover the example. Change whichever of them is wrong |
| A true finding in another change | Good. Tell the owner, because that code has landed |
| A wrong finding in another change | Say what the rule leaves alone, in the rule or under "Exceptions", or narrow `applies` |
| Several findings that are true and do not matter | The rule asks for more than the owner wants. Make it smaller |

Run the same command again after each edit. `tenet serve` shows what each reviewer looked at and said.

## 6. Stop

Stop when the change you named is found three times of three, the examples read as they should, and you would act on every finding in the
other changes. Three rounds are usually enough. If it still misses after that, the rule probably needs something a reviewer cannot see, or is
two rules. Tell the owner what you tried.

Then run `tenet`, fix the bug itself if nobody has, and put the result in the pull request:

> Adds `a-grant-ends-with-its-subject`. On a73db06, which let staff of a closed branch go on reading its loans, it finds the problem in 3 of
> 3 reviews, and the other contracts in 0 of 3. No findings on the last 4 other changes.

## Look after the ones you have

- When a reviewer is wrong twice in the same way, reword its contract, and use `--on` with the change it was wrong about.
  There, finding nothing is the good result.
- `tenet --all .contracts` reviews every contract as it stands.
- Delete a contract when a check has taken over its rule, or when nobody would act on what it finds.
