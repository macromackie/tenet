---
type: architecture
title: Design
description: How one check works, where the code lives, and what we chose not to build.
---

# Design

## A contract

One Markdown file in `.contracts/`, holding one rule. The file name is its id and the title is the rule.

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    The queue decides whether a failed job runs again. Everything it calls makes one attempt and reports what happened.

    ## Why
    Two layers of retries turn one failure into nine emails.

    ## Bad
    (examples that break the rule, each below a line that says what it shows)

    ## Good
    (the same job done right)

    ## Exceptions
    - Scripts that a person runs by hand.

`applies` is a path pattern relative to the folder that holds `.contracts/`, so a package can keep its own rules beside
its code. `Bad` is required, because a rule nobody can break is a wish. Bad and Good are the words that most
style guides use, and neither has to match the other one for one. A Markdown file without `applies` is not a
contract.

If a linter or a test can check a rule, that is the better home for it. Add `## Proven by` naming the check, and the
reviewer judges only whether that check still proves the rule.

What makes a good contract is itself a contract, `every-contract-can-be-broken`. It needs no code: it governs the Markdown files in
`.contracts/`, and its reviewer works like all the others.

## One check

1. **Freeze.** Git writes the working tree, including new files, to a tree object in a temporary store. Everything after
   this reads that snapshot, so the agent can keep editing. The change is the difference from the merge base.
2. **Choose.** A contract governs a changed file when `applies` matches its path. A renamed file keeps the contracts of
   its old path too, so a move cannot shed them.
3. **Count.** Size, copies and perplexity (below), and the names that the change stopped using but that a few lines still mention.
4. **Ask.** Each contract gets its own reviewer, and a contract with a lot to check gets several, all at the same time. Every one of
   them sees the whole change, each changed file in full with its added and removed lines marked, because a rule about one file is
   often broken by how another uses it. Then comes the contract, the files to answer for, and the open findings. The reviewer can
   `read` and `search` the snapshot, and ends by calling `verdict`.
5. **Prove.** The host rejects a finding whose quote is not in the change, and the reviewer gets to correct it once. What
   it newly finds goes to a checker, on a model from another family, which takes those findings together and tries to disprove each
   one. It also has to say what goes wrong because of a finding, as one concrete case. What it disproves is dropped, and so is a finding
   that nothing goes wrong from.
6. **Put together.** The coordinator reads what is left. Findings with one cause become one, and two that pull in different directions
   get one thing to do that settles both. The few that would do real harm go first, because a long list is cut and the rest can wait.
7. **Report.** Contracts are checked off as they finish. Findings come last, because the end of the output is what agents read
   most reliably.

Coding agents often stop a command after two minutes, so a run stops itself at 110 seconds. Running it again continues the
same reviewers.

## Three agents

| Agent | How many | What it decides |
| --- | --- | --- |
| **Reviewer** | One for each contract. With a lot to check, the work is split | Does the change keep this contract? |
| **Checker** | One for each reviewer that finds something, and one for each contract that the author gives reasons about | Does this finding stand? |
| **Coordinator** | One | Nothing. It puts findings together and talks to the author |

A checker has not seen the discussion before it, whether it is asked about a new finding or about the author's reason against an old one.

## Trying a contract

`tenet eval <contract>` runs the same reviewers and checkers on changes that already landed. It has nothing of its own to judge with, so what
it shows is what an author would have seen.

1. **The examples.** One small question holds the contract without its headings "Bad" and "Good", and the examples in a mixed order. A model
   says for each one whether it breaks the rule. Where it disagrees with the contract, the contract is unclear or the example is wrong. The
   answer is shown, and nothing depends on it.
2. **The change named with `--on`.** A commit is compared with its first parent. Every contract that governs it reads it three times, because
   one answer from a model says little. Findings are put together across the readings by the coordinator, and each is shown with the
   number of times it was found, with this contract and without it. "Without" is what the other contracts found. For a contract that is
   being edited, it is what the old wording found.
3. **Other changes.** The last eight on the main branch that touch a file it governs are read once each, by this contract only, and by its
   old wording if it is being edited. Everything it finds there is shown. Code cannot tell which of it is noise, so Tenet does not try.

Readings of one change are separate from each other, and no reviewer is told what another one found. The contracts are the ones in the working
tree, and so are the examples, but the code is from the commit. A table in a contract may therefore name files that did not exist yet.

Answers are kept in `.tenet/eval/` for a day, under what was asked. Rewording a contract asks only about that contract again, and running the
same command twice asks nothing. The run is recorded like a review, and `tenet serve` shows it.

## The coordinator

The author of the change talks to one agent, however many are at work. It has three small jobs, each a single question with a typed
answer:

- It puts findings together, as above.
- It hears a reply. It sorts the author's words into reasons and the rest, and answers the rest. Reasons go to a fresh checker, those about
  one contract together.
- When the change touches a contract, it reads all of them side by side and names any two that contradict or repeat each other. It is not
  shown their examples, which often come from another codebase. With them, it took two examples for two rules in every run we measured.
  It leaves aside whether one of them keeps the contract about contracts, which has a reviewer of its own.

It never judges. Judges give way to persistence, so the agent that has the conversation is not the one that decides.

## What makes it fast

- Everything that can run at once does. A change of 122 files has 78 reviewers, each with 300 changed lines of
  its own to go through, and takes as long as the slowest. Forty-eight of them ask at the same time. More than that was no faster.
- Nobody waits for the counting. It has a thread of its own, and only the reviewers who are shown its results start after it.
- The change goes first in every question, so that the provider reads it once and all the reviewers share its cache. On a large change
  one reviewer starts about a second early to fill it. On a small one nobody waits, because reading it again costs less than the second.
- A reviewer is shown what it would look up first, because every round of lookups makes the run longer. Where names were left behind, that
  is the code around each of them.
- Reviewers ask for all the files and searches they want in one go, and then they have to answer. Only the
  coordinator, when it reads a reply, can look three times. Reviewers used to have three rounds too, and spent nearly all of them on
  files that they had been shown.
- The last request leaves a model no choice but to answer. Told so in words, one in seven looked something up instead, and the whole run
  waited for it. Anthropic refuses this for models that think, so Haiku still gets the words.
- One round has to be enough, so a search says more than the line it found: above each match is the line that opens its function or table.
- The models are chosen for speed. Haiku reviews small changes. Above about 40,000 tokens Haiku slows down and misses more, so Ember
  takes over. The [evals](../evals/README.md) have the numbers. Ember runs at Google, which starts to answer in half the time that Meta
  needs. OpenRouter passes over a host that cannot write as much as a question allows, and does not say so, so every question allows
  32,000 tokens and not the most that the model can write.
- An answer is used again while its question is word for word the same, everything the reviewer looked up still reads the same, and it
  says something about every open finding. A run with nothing new to ask takes about a second.
- A run lasts as long as its slowest answer, so a question is asked a second time when nothing of its answer has come after four seconds, or
  at once when a host refuses it. The first complete answer counts. An answer that is already being written gets no rival, because the
  short one would win, and that is often the one that found nothing.
- Git is asked once for each thing. The first of 78 reviewers to need a changed file or its lines gets those of every changed file, and the
  others find them there.
- A request that has been silent for 20 seconds is given up and sent again.
- Bun compiles Tenet to machine code before it ships. It starts in 9 ms, where Bun needs 63 ms to start the source, and its own work in
  a run takes a quarter to a third less time.

## Three numbers

They are counted by code, printed on every run, and never turn anything red by themselves.

| Number | What it is | What it holds in check |
| --- | --- | --- |
| **Size** | Lines added and removed | Growth |
| **Copied** | New lines that repeat 40 or more tokens found elsewhere in the repository | Pasting |
| **Perplexity** | How many choices the next token seems to have, on average, to a model that has read only this repository. Shown beside what is usual here | Code that does things its own way |

Each covers for another. Perplexity alone would reward pasting, because repeated code is easy to predict. So copied lines
are found first, left out of perplexity and counted on their own. Size catches padding, which is also easy to predict. The first
file of its kind is left out as well, since nothing in the repository says what is usual for one.

The model is a table of short token sequences counted from the repository itself. It runs on the machine in one or two seconds,
costs nothing, and gives the same answer every time. Names are split into words, so `sendMail` is unsurprising in a
codebase that already says `send` and `mail`.

The copied lines and the most surprising lines are shown to the reviewer of any contract whose text mentions copies or
surprise. That is how a number can lead to a finding: a reviewer still has to say what is wrong and quote it.

## What is remembered

`.tenet/` holds one small JSON file per branch, ignored by git.

- **Findings**, numbered, each open, fixed or accepted, with the reason and whether it could be checked. They follow their code when a file
  is renamed.
- **Answers**, with a hash of everything the reviewer looked up.
- What the coordinator put together, what it said about the contracts, and the last few replies.

The conversations live in a Pi database beside it while a run is unfinished, and are deleted when it ends.

## Watching a run

Every run writes down in `.tenet/traces/` what each agent did: which model it used, when each call to the model began and ended,
what it looked up, what it said and what that cost. The last 50 runs are kept. `tenet serve` shows them in a browser: who was asked,
which findings were disproved, what the run waited for, and what each model cost. It also shows a run that is still going.

The page is served to this machine only, because a trace quotes code. It needs no key and loads nothing from elsewhere. A run without
a model key is not recorded, because then a subagent of the author answers the questions, and Tenet cannot see it work.

## Modules

The table is in [every-file-has-a-home](../.contracts/every-file-has-a-home.md), where Tenet checks it. Plain TypeScript on Bun, which
also checks, lints, formats, tests and compiles it, and two dependencies: Pi and the system `git`. What people run is one compiled
file, `bin/tenet`, that needs neither Bun nor `node_modules`.

## What we chose not to build

- **A configuration file, severities, or a machine-readable output format.** Each is a second way to say what a contract
  says, or a second reader to keep happy.
- **A limit on size, copies or perplexity.** Replaying a 10% size budget over a week of real changes would have failed 16 of 35,
  including a small repair. A limit also teaches agents to golf.
- **Program analysis.** The first Tenet had 20,914 lines of it. Reviewers read code, and linters already check imports.
- **A chat with a judge.** The author can talk to the coordinator as much as they like. Each reason gets one fresh look.
- **One reviewer for contracts that are close to each other.** We built it and measured it. It missed more and was no faster.
- **Comments that silence a finding.** They break inside strings, JSON and Markdown, and stay after the reason is gone.
- **A command that writes or improves contracts.** We planned `tenet learn`, which would have turned a missed bug into a rule by itself. The
  agent outside already knows the bug, the code and what the owner meant, and is good at trying again. It lacked a way to see whether
  its words work.
- **A score for a contract.** A number invites work on the number. The findings themselves say what to change.
- **Automatic refactoring.** Agents carry out a redesign much better than they choose one, so choosing is a deliberate step.
