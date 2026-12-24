---
type: strategy
title: Goals
description: Who Tenet is for, what it does for them, and how we will know it works.
---

# Goals

Tenet reviews a change the way a test runner tests one. An agent finishes some work, runs `tenet`, fixes what it finds
or says why it is fine, and lands the change.

The person who owns the codebase writes down what should be true of it, in plain English, one page per rule. Those pages
are called contracts. Tenet gives each contract to its own reviewer and checks them off.

## What it is for

- **A codebase that gets easier to work in as it grows.** Agents write code faster than anyone can read it, and mostly
  by adding. Tenet pushes the other way on every change: one way to do each job, nothing left behind, code that reads
  the way the code around it leads you to expect.
- **Moving toward the best design, not the nearest one.** A contract may describe a shape the code does not have yet. No
  change may move further from it, and each one can move closer.
  The owner says what good looks like and holds strong opinions about it, and everything already there can be rewritten to get closer.
- **A tool agents choose to run.** It has to be quick, right when it complains, and willing to be told it is wrong. It should help
  agents land good work sooner, and never be one more gate.
- **Rules that get better with use.** Most bad reviews come from a bad contract, and most missed problems from a missing one. A problem that
  got through should end as a contract that catches the next one, with proof that it does.

## Who does what

- **The owner** decides what should be true, and is asked only about that. They should not have to approve each change.
- **The agent that does the work** writes the code and the contracts, and improves both. It knows the task, and it can try something, look
  at the result and try again.
- **Tenet** reviews and measures. It runs many small agents at once, so that the one doing the work talks to a single voice and gets one
  clean answer. It never edits code or contracts.

We design for the agents that are coming. They get faster and better every few months, so Tenet gives them plain rules, plain answers and
short commands, and does not do their thinking in code of its own.

## What comes first

Speed, then quality, then cost. Ten times the cost for a run that is five times faster is a good trade. A faster run that misses
more is not, unless it misses very little more.

## How we will know

| We want | We measure |
| --- | --- |
| Quick enough to run before every commit | A small change takes about 10 seconds, and one of a hundred files about 20 |
| Right when it complains | At least 9 in 10 findings are real |
| Worth running | It finds more of the planted problems than one capable agent given the same contracts and a shell |
| Contracts that work | A new one finds the problem it was written for in 3 reviews of 3, and nothing in other changes that its owner would not act on |
| Finished | Every run ends in an answer. A run cut short continues where it stopped |
| Small | Tenet's own source, with the page that `tenet serve` shows, stays under 3,700 lines |

The [evals](../evals/README.md) hold the current numbers. A part of Tenet that does not improve them is deleted.

The limit on lines was 3,300 until `tenet eval` was added. It took 370 lines, and with it an agent can see whether a rule
works before others have to live with it. Raise the limit only for something like that, which nobody could do before.

## What it is not

Tenet does not run tests, lint, format, fix code, block merges or score people. The repository already has tools for the
first three, and the agent does the fixing.
