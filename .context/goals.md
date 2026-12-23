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
- **A tool agents choose to run.** It has to be quick, right when it complains, and willing to be told it is wrong.

## What comes first

Speed, then quality, then cost. Ten times the cost for a run that is five times faster is a good trade. A faster run that misses
more is not, unless it misses very little more.

## How we will know

| We want | We measure |
| --- | --- |
| Quick enough to run before every commit | A small change takes about 10 seconds, and one of a hundred files about 20 |
| Right when it complains | At least 9 in 10 findings are real |
| Worth running | It finds more of the planted problems than one capable agent given the same contracts and a shell |
| Finished | Every run ends in an answer. A run cut short continues where it stopped |
| Small | Tenet's own source, with the page that `tenet serve` shows, stays under 3,300 lines |

The [evals](../evals/README.md) hold the current numbers. A part of Tenet that does not improve them is deleted.

## What it is not

Tenet does not run tests, lint, format, fix code, block merges or score people. The repository already has tools for the
first three, and the agent does the fixing.
