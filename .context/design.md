---
type: architecture
title: Design
description: How one check works, where the code lives, and what we chose not to build.
---

# Design

Tenet checks a frozen change against the owner's contracts. The author edits
and tests the code. The [evaluation suite](../workspaces/evals/README.md)
owns the simulated authors, tasks, answer keys and scoring. None ship in the CLI.

## A contract

Write each rule in a Markdown file directly inside the repository or package's
`.contracts/` directory. The title states the rule.
For example, `jobs/.contracts/attempts.md` has the ID `jobs/attempts`.
`tenet rules <path>` lists titles and file paths relative to the current
directory. Open the file for the full rule. `tenet eval` accepts its ID or path.

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    The queue decides whether a failed job runs again. Everything it calls makes one attempt and reports what happened.

    ## Why
    If the queue and the sender each try three times, one job can make nine attempts.

    ## Bad
    A sender retries a failed call before reporting failure to the queue.

    ## Good
    The sender reports the first failure to the queue.

    ## Exceptions
    - Scripts that a person runs by hand.

`applies` takes one or more path patterns relative to the folder that holds
`.contracts/`. The example above covers files under `jobs/src/queue` and `jobs/src/mail`.
The [parser](../workspaces/cli/src/contracts.ts) skips ordinary Markdown
without front matter. A contract needs `applies`, a title and a `## Bad` section.

Leave rules a linter or test can enforce to those checks. Link to a test
from the contract to ask whether it still proves the rule. The author runs it.

When the rule relies on a particular specification, link to it from the contract.
Tenet shows the reviewer and checker an excerpt of up to 3,000 characters from
each of the first four distinct local files linked in Markdown. It resolves paths
from the contract, reads the frozen files and ignores external URLs. A link gives
the reader evidence. Only the contract defines what must hold. No file name,
including `REQUEST.md`, carries special authority.

[`every-contract-can-be-broken`](../.contracts/every-contract-can-be-broken.md)
governs the contracts themselves. Tenet reviews it like any other rule.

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
4. **Review.** Parallel reviewers see their contract, assigned files, previous
   decisions and surrounding changes. Tenet labels complete files, excerpts and
   cuts. Reviewers can look up missing evidence in the frozen files. They trace
   the result through each caller, including paths that bypass the edit.
   For a behavior change they compare a small failing case with a nearby
   working one. The owner's request can explain a difference from the old code.
5. **Check.** A fresh checker tries to disprove each new or revised claim.
   It checks the cause and [each claimed consequence](principles.md#what-deserves-a-finding)
   against the code. The reviewer anchors the finding to the diff. The checker
   supplies the explanation, “Done when” and any title and supporting quote.
   If a reviewer twice misquotes a line for a new claim, Tenet gives the
   checker the changed file entry instead. It omits a supporting quote
   it cannot locate in the frozen files or base.
6. **Group.** Combine findings that one edit can settle under one issue number.
   The author sees the summary in place of the individual reports. Keep each
   distinct input, actual result and required outcome, including differences
   between callers that the fix must preserve.
7. **Report.** Start with the result, scope and tree. For diffs, show the resolved comparison commit
   beside the base name. Show the current problem and “Done when”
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

A checker starts a fresh conversation. For a new or revised finding,
it checks the reviewer's example and earlier decisions against the contract
and current code. It asks what check would expose a partial fix.

For a reply, the checker gets a separate question. Does the reason settle
all, part or none of the finding? If the checker accepts a reason but cites
code as a contradiction, Tenet asks it to correct the answer. If the conflict
persists, the finding stays open and the review is unfinished.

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

- It groups findings that share a fix. If contracts require incompatible outcomes
  for one case, it keeps the agreed requirements and asks the owner to choose.
  Tenet checks that no finding appears in two groups before saving the answer.
  If the coordinator cannot correct an overlap, the review stays unfinished. The
  [grader](../workspaces/evals/src/grade.ts) checks what the author sees separately
  from the findings that went into it.
- It answers questions and sends corrections and exceptions to a fresh checker
  for each contract. A reason for one issue applies to all its original findings
  that remain open.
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
- For names left behind in unchanged files, show up to 30 lines on each side.
  Merge neighboring excerpts and skip the gaps. Limit the combined preview
  to 12,000 characters. Reviewers can still read more.
- Reviewers ask for all the files and searches they want in one go, and then they have to answer. Only the
  coordinator, when it reads a reply, can look three times. Reviewers used to have three rounds too, and spent nearly all of them on
  files that they had been shown.
- The last request leaves a model no choice but to answer. Told so in words, one in seven looked something up instead, and the whole run
  waited for it. Anthropic refuses this for models that think, so Haiku still gets the words.
- A search shows the line that opens the surrounding function or table. Only lines marked
  with `:` matched. Lines marked with `=` give context. Git uses extended regular expressions
  for ordinary patterns. For shorthand like `\b`, it uses Perl-compatible expressions. If Git
  lacks that support, the search reports a failure and suggests a plain name.
- Haiku reviews changes until the shared part of a question exceeds 150,000 characters. Then Ember
  takes over. Actual token counts vary with the text and include the individual assignment. Ember runs at Google, which starts to answer in half the time that Meta
  needs. OpenRouter passes over a host that cannot write as much as a question allows, and does not say so, so every question allows
  32,000 tokens and not the most that the model can write.
- Reuse a review only for the same comparison tree, working tree, selected changes, contract, assignment,
  instructions, schemas, models and review method. A change anywhere in either tree can affect even a search
  that previously found nothing. This conservative choice costs extra calls on unrelated edits.
- If a model takes four seconds to start writing, send a second request.
  Take the first complete answer. Once writing starts, a shorter answer
  could win just by finding less. Both copies ask for a verdict on the
  last turn. If the host rejects the tool format, retry without forcing
  that tool. An access denial (HTTP 401, 402 or 403) never starts
  another request. Both copies ask the same question. A valid answer
  from a copy already in flight counts. If neither succeeds, report
  the denial and leave the question unfinished.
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

Git ignores `.tenet/`, where Tenet keeps decisions between reviews. The last
review on a branch records the comparison and paths for `tenet reply`. A reply
checks the current diff. An edit may already have fixed the issue.

Keep the branch name and comparison separate when choosing a history.
Hash the pair in `.tenet/history/`. The older filenames could mix replies
from `fix/ui` and `fix_ui`, or the whole repository on `fix` and a diff on
`fix@all`. Leave ambiguous files in place. If they contain open issues,
name the file on reviews and replies until the author accounts for those
issues and archives the file. Carry identifiable findings and reply
numbers forward until a reviewer or checker settles them.

If an author disproves part of a finding, the checker must show what still
breaks the same rule in the same operation. Tenet replaces the explanation and
“Done when” in the finding and the saved review. It drops the old title and
supporting quote unless the checker supplies them again. The finding keeps
its number and reply history. For each open finding with a reply, the report
shows only the latest checker explanation. “Narrowed” marks a correction and
“Refused” a rejected reason. After two consecutive refusals on every finding
in an issue, Tenet suggests fixing it or asking the owner.

After an edit, fresh reviewers read earlier decisions, start with the repair
and check the whole assignment. For the same base and scope, reviewers and
checkers get the names of edited files, including those that left the diff.
Git object IDs, modes and rename sources distinguish edits even when line
counts match. When Git still has the previous tree, Tenet includes recent
hunks within the selected paths and omits removed text. Temporary trees
usually disappear. In that case the file list alone cannot say when a
particular line changed.

The reviewer gets all open findings and accepted reasons for its work and up to
six recent fixes or dismissals. For a partial assignment, Tenet shares a short
excerpt budget across the assigned files. The full review still covers every
selected file with a matching contract. For a late claim, explain what the repair
broke, which premise changed or what evidence the earlier review missed. The
checker can supply that evidence independently.

The reviewer traces the original example and each named caller through the repair.
If the repair singles out that example, try another input the same rule covers.
Give one answer for each open finding and each finding with an accepted reason.

| Decision | What happens |
| --- | --- |
| Fixed | Show how “Done when” holds or why it was mistaken. For a design rule, show who owns the decision. The finding closes. Former exceptions stay in history. Restoring the breach requires a fresh decision. |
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
waited for, which findings were disproved and what each model cost. Select an
agent to compare the size of the shared context with its own question. These
character counts describe the initial prompt. Later calls can also include
tool results. A rejected answer leaves the validation error in the
trace, including the reason Tenet asked for a correction.

The reported cost covers calls completed during this command, including duplicate
requests. Resuming a review leaves earlier charges in the earlier run. A provider
may bill a canceled request without reporting its cost to Tenet.

A trace quotes code. `tenet serve` checks access at startup, then serves the page
only on this machine. The page loads nothing from elsewhere.

## Modules

The [module map](../.contracts/every-file-has-a-home.md) assigns each job
to one place. Bun checks, lints, formats, tests and compiles TypeScript.
The executable, `bin/tenet`, includes Pi and uses the system `git`.
Users need neither Bun nor `node_modules`.

The [evaluation suite](../workspaces/evals/README.md) reads the trace and
grades the report the author sees. One [author loop](../workspaces/evals/src/turn.ts)
owns the sequence of edits, tests, reviews and submission. Each language owns
its editor and test environment. [JavaScript workflows](../workspaces/evals/src/workflows/run.ts)
use QuickJS in WebAssembly. [Python packages](../workspaces/evals/src/incidents/environment.ts)
run in disposable containers.

## What we chose not to build

- **A configuration file, severities, or a machine-readable output format.** Each is a second way to say what a contract
  says, or a second reader to keep happy.
- **A limit on size, copies or perplexity.** Replaying a 10% size budget over a week of real changes would have failed 16 of 35,
  including a small repair. A limit also teaches agents to golf.
- **Program analysis.** The first Tenet had 20,914 lines of it. Reviewers read code, and linters already check imports.
- **A permanent reviewer conversation.** Keep the decisions and the evidence
  behind them. A fresh checker can challenge earlier reasoning on the current code.
- **An automatic finish after three runs.** A later repair can introduce
  a real defect. [Measure how often authors finish](evaluation.md#decide-what-to-keep)
  and investigate long sessions.
- **One reviewer for contracts that are close to each other.** We built it and measured it. It missed more and was no faster.
- **Comments that silence a finding.** They break inside strings, JSON and Markdown, and stay after the reason is gone.
- **A command that writes contracts.** The author knows the bug, the code and
  the owner's intent. `tenet eval` lets the author test the rule.
- **A score for a contract.** A number invites work on the number. The findings themselves say what to change.
- **Automatic refactoring.** The author chooses the design and edits the files.
