---
type: strategy
title: Principles
description: The nine rules that settle arguments about Tenet.
---

# Principles

Each one rules something out. If a proposal breaks one, change the proposal or change this page first.

1. **Every judgement is a contract. Choosing files and counting are code.** There is no configuration file, rule pack,
   severity or special mode. If Tenet should care about something, someone writes a contract that says so.

2. **Red stays red until a reviewer says it is fixed.** A finding is remembered and asked about again by number. Editing
   nearby code, or asking twice, does not clear it.

3. **Red is proven and green is complete.** A finding quotes the code and survives a checker that tries to
   disprove it and has to say what goes wrong because of it. Green means every contract that governs the change got an
   answer. If none does, Tenet says so and does not call it green.

4. **A true reason wins, and everyone can see it.** The agent can say why a finding is fine. A fresh checker may refuse
   only by pointing at the code that contradicts the reason. Every accepted reason is counted on the line that goes in
   the pull request, and printed below it.

5. **Judge the direction, not the past.** Only what a change makes worse can turn it red. Old problems are listed by
   `tenet --all`, when someone wants to work on them.

6. **Own as little as possible.** Git already stores snapshots, finds renames and searches trees.
   [Pi](https://github.com/earendil-works/pi) already runs agents that survive a crash. The repository already has a
   linter and a test runner. Tenet is what is left.

7. **One voice.** Many reviewers work at once, and the author never has to know. Findings with one cause arrive as one, contracts that
   contradict each other are named, and one reply can answer everything.

8. **When an answer is wrong, narrow the contract, then the prompt, then the model. Write code last.** The first Tenet
   answered each wrong verdict with more code and grew by two thirds in a week.

9. **Tenet measures a contract, and the agent improves it.** A contract is code for reviewers, so it is tested like code: on its own examples,
   on the change it was written for, and on changes that should pass. Tenet prints what happened and gives no score. It never proposes a
   rule or rewrites one, because the agent outside knows what the owner meant and Tenet does not.
