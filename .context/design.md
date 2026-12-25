---
type: architecture
title: Design
description: How one check works, where the code lives, and what we chose not to build.
---

# Design

Tenet checks a frozen change against the owner's contracts. The author edits the code and
tests the result. The [evaluation suite](../workspaces/evals/README.md) measures whether the
review helped. It owns the tasks, answer keys and grading rules. None ship in the CLI.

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

When the rule relies on a particular specification, link to it from the contract.
Tenet shows the reviewer and checker an excerpt of up to 3,000 characters from
each of the first four distinct local files linked in Markdown. It resolves paths
from the contract, reads the frozen files and ignores external URLs. A link gives
the reader evidence. Only the contract defines what must hold. No file name,
including `REQUEST.md`, carries special authority.

What makes a good contract is itself a contract, `every-contract-can-be-broken`. It needs no code: it governs the Markdown files in
`.contracts/`, and its reviewer works like all the others.

## One check

Every command except `--help` and `--version` verifies `OPENROUTER_API_KEY` with OpenRouter first.
This request sends no code. Failure stops the command with exit 2, even on an exact repeat.
The reviewer and checker must answer through OpenRouter. A scripted provider in a test can
demonstrate how Tenet handles a failure. It cannot approve an author's change.

1. **Freeze.** Git writes the working tree, including new files, to a tree object in a temporary store. Everything after
   this reads that snapshot. Test that version while waiting. Any further edit needs its own review.
2. **Plan.** Select the requested changes and match contracts against both paths of a rename. Give each
   reviewer a list of files to check. Only those files can cause a finding. Evidence may come from anywhere.
3. **Measure.** Count size, copies, unusual lines and names still mentioned after an edit. Point out the same
   examples for the same files, whatever words the contract uses.
4. **Review.** Reviewers work in parallel. Each sees its contract, assigned files, previous decisions and the
   surrounding changes that fit in the question. Tenet labels complete files, excerpts and cuts within
   excerpts. Use the supplied code where complete and look up missing evidence in the frozen files.
   Follow each required outcome from its callers to the result. Try routes that
   bypass the edited code. Keep earlier state and try the next operation after
   a failure or a policy change. Show the case that breaks and the one to preserve.
   A direct breach of a design rule or a policy that already needs two edits counts too.
5. **Check.** A fresh checker tries to disprove each new or revised claim. It compares
   the nearest failing and working cases and checks the outcome that would settle the
   issue. A quote can identify an unchanged route in an assigned file. Establish
   which edit creates the obligation before blocking on it. A confirmed problem
   needs a consequence, the evidence and a description of what must work.
6. **Group.** Combine findings that one edit can settle. The issue gets one visible number.
   Each contract still decides separately on reasons offered in a reply.
7. **Report.** Start with the result, scope and tree. Show the current problem and “Done when”
   together. List exceptions so the person merging can see what was accepted. Rerun Tenet
   after editing. Each time it prints a report it saves the full list in `.tenet/issues.txt`
   if space runs out, or removes the file if the list fits. If a run stops before reporting,
   the previous file stays in place.

Coding agents often stop a command after two minutes, so a run stops itself at 110 seconds.
Rerun with the same inputs to continue interrupted questions.

## Three agents

| Agent | How many | What it decides |
| --- | --- | --- |
| **Reviewer** | One for each contract. With a lot to check, the work is split | Does the change keep this contract? |
| **Checker** | One for each reviewer that finds something, and one for each contract that the author gives reasons about | Does this finding stand? If so, what would resolve it? |
| **Coordinator** | One | Nothing. It puts findings together and talks to the author |

A checker starts a fresh conversation. For a proposed finding, it can see the reviewer's
explanation and earlier decisions. It checks these against the contract and current
code. For a dispute, it checks the author's reason against the finding as it stands now.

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

Answers, including the example classifications, are kept in `.tenet/eval/` for a day, under what was asked. Rewording a contract asks only about that contract again, and repeating the
same command needs no new model answer. The run is recorded like a review, and `tenet serve` shows it.

## The coordinator

The author talks to one agent. The coordinator has three jobs. Each takes one question
and returns a typed answer.

- It combines findings that share a fix or ask for conflicting edits. The author sees the combined
  explanation and “Done when”. The coordinator can lose an important condition when it rewrites
  the advice. The [grader](../workspaces/evals/src/grade.ts) checks the result the author sees
  separately from the findings that went into it.
- It hears a reply. It sorts the author's words into reasons and the rest, and answers the rest. Reasons go to a fresh checker, those about
  one contract together.
- When the change touches a contract, it reads all of them side by side and names any two that contradict or repeat each other. It is not
  shown their examples, which often come from another codebase. With them, it took two examples for two rules in every run we measured.
  It leaves aside whether one of them keeps the contract about contracts, which has a reviewer of its own.

A fresh checker decides each dispute. This [reduces the influence of earlier arguments](evidence.md#reviewing-with-models).

## What makes it fast

Independent reviewers run together. A checker can start as soon as its reviewer returns a
finding. Grouping waits for the open findings. A slow lookup can therefore delay an entire
review. [Measured review times](evidence.md#where-did-the-time-go) include these waits.

- One 122-file change took 78 reviewers. Up to 48 requests run at once. Higher limits made
  that review no faster.
- A worker measures the change once. Reviewers share its results. Saved answers need no new model call.
- The change goes first in every question, so that the provider reads it once and all the reviewers share its cache. On a large change
  one reviewer starts first. Others wait until it starts receiving a response or two seconds pass, whichever comes first. On a small change nobody waits.
- A reviewer is shown what it would look up first, because every round of lookups makes the run longer. Where names were left behind, that
  is the code around each of them.
- Reviewers ask for all the files and searches they want in one go, and then they have to answer. Only the
  coordinator, when it reads a reply, can look three times. Reviewers used to have three rounds too, and spent nearly all of them on
  files that they had been shown.
- The last request leaves a model no choice but to answer. Told so in words, one in seven looked something up instead, and the whole run
  waited for it. Anthropic refuses this for models that think, so Haiku still gets the words.
- One round has to be enough, so a search says more than the line it found: above each match is the line that opens its function or table.
- The models are chosen for speed. Haiku reviews small changes. Above about 40,000 tokens Haiku slows down and misses more, so Ember
  takes over. The [evals](../workspaces/evals/README.md) have the numbers. Ember runs at Google, which starts to answer in half the time that Meta
  needs. OpenRouter passes over a host that cannot write as much as a question allows, and does not say so, so every question allows
  32,000 tokens and not the most that the model can write.
- Reuse a review only for the same comparison tree, working tree, selected changes, contract, assignment,
  instructions, schemas, models and review method. A change anywhere in either tree can affect even a search
  that previously found nothing. This conservative choice costs extra calls on unrelated edits.
- A run lasts as long as its slowest answer, so a question is asked a second time when nothing of its answer has come after four seconds, or
  at once when a host refuses it. The first complete answer counts. An answer that is already being written gets no rival, because the
  short one would win, and that is often the one that found nothing. Both copies ask for a final verdict
  on the last turn. Only a failed request retries without forcing that tool.
- Git is asked once for each thing. The first of 78 reviewers to need a changed file or its lines gets those of every changed file, and the
  others find them there.
- A request that has been silent for 20 seconds is given up and sent again.
- Bun compiles Tenet to machine code before it ships. It starts in 9 ms, where Bun needs 63 ms to start the source, and its own work in
  a run takes a quarter to a third less time.

## Three numbers

They are counted by code, shown in the trace, and never turn anything red by themselves.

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

Reviewers see hints for their assigned files. They must connect any reported problem to the contract.

## What is remembered

Git ignores `.tenet/`. The last review on a branch records the comparison and paths for
`tenet reply`. A reply checks the current diff before it applies a reason. An edit may
already have fixed the issue or changed the claim the author meant to answer.

After an edit, a fresh reviewer starts with the repair and checks the whole assignment.
For the same base and scope, the reviewer and checker get the names of edited
files, including files that left the diff. Git object IDs, modes and rename
sources distinguish edits even when line counts match. When Git still has the
previous tree, Tenet includes recent hunks within the selected paths, omitting
removed text. Temporary trees usually disappear. In that case the file list
alone cannot say when a particular line changed.

The reviewer gets all open findings and accepted reasons for its work and up to
six recent fixes or dismissals. For a partial assignment, Tenet shares a short
excerpt budget across the assigned files. The full review still covers every
selected file with a matching contract. For a late claim, explain what the repair
broke, which premise changed or what evidence the earlier review missed. The
checker can supply that evidence independently.

The reviewer gives one answer for each open finding and each finding with an accepted reason.

| Decision | What happens |
| --- | --- |
| Fixed | Explain why the trigger is gone or the claim was mistaken. The finding closes. Any former exception stays in the history. Restoring the breach requires a fresh decision. |
| Still accepted | Use this only when a checker already accepted a reason for this finding. Explain why it still applies. A rule’s written exceptions alone cannot give a finding this status. |
| Current breach | Link the finding by number and give current evidence. A checker verifies the same rule and operation are involved and decides whether the claim stands. |

A different operation needs its own finding, even on the same line. A dismissed claim
never became an issue. If new evidence establishes a breach, report it as new and
explain what changed or was missed. The checker can see that explanation even without
a link to an earlier finding. An older fix outside the six recent decisions can
return under a new number.

## Moves and interruptions

- If a reviewer or checker skips a finding or answers it twice, keep the other
  valid answers. Ask for the missing or conflicting decisions within the same
  retry limit. An unresolved omission or contradiction leaves the review unfinished.
- Follow a rename recorded by Git. For an untracked move, a matching line is a clue.
  Give one reviewer the candidate destinations. Ask for a wider review when a
  candidate lies outside the selected paths.
- A disputed link cannot silently close the old issue. The checker may close it by
  separately explaining why the original trigger is gone and required behavior holds.
- An interrupted reply keeps the original issue numbers so a retry reaches the same findings.
  Until the coordinator finishes, the count refers to those original groups. Read each
  current finding in the group. The coordinator can split the group when the reply completes.
- An earlier pass can miss a problem that a later review finds and the author
  fixes. Restoring the old files must give a reviewer a chance to catch it.
  Compare fixes across the contract because a repair can move the problem to
  a file absent from the restored change. Recheck a past pass when those fixes
  have changed, even if it means repeating work in another file.
  A checker can reconsider a known finding directly if another reviewer does
  not already own it.
- Rerun an interrupted command to resume. The saved answer must still match the
  question, including any accepted reasons. Tenet clears each conversation when it
  finishes. No manual cleanup is needed.

## Watching a run

When Tenet asks a model, it records the calls, lookups and answers in
`.tenet/traces/`. It keeps the last 50 traces. `tenet serve` shows what each run
waited for, which findings were disproved and what each model cost. You can also
watch a run in progress. A rejected answer leaves the validation error in the
trace, including the reason Tenet asked for a correction.

The reported cost covers calls completed during this command, including duplicate
requests. Resuming a review leaves earlier charges in the earlier run. A provider
may bill a canceled request without reporting its cost to Tenet.

A trace quotes code. `tenet serve` checks access at startup, then serves the page
only on this machine. The page loads nothing from elsewhere.

## Modules

The table is in [every-file-has-a-home](../.contracts/every-file-has-a-home.md), where Tenet checks it. Plain TypeScript on Bun, which
also checks, lints, formats, tests and compiles it. The CLI uses Pi and the system `git`. What people run is one compiled
file, `bin/tenet`, that needs neither Bun nor `node_modules`.

The [evaluation suite](../workspaces/evals/README.md) reads the trace and uses the CLI's issue
text and display limit. Its [workflow runner](../workspaces/evals/src/workflows/run.ts)
reviews a draft in a disposable Git repository. It applies the authors' edits in memory
and passes the resulting files to the next author. For these small JavaScript projects,
the runner uses QuickJS to run each example and hidden check in a fresh WebAssembly
VM with no host APIs. The CLI has no dependency on QuickJS.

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
