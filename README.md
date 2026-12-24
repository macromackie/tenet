# Tenet

Tenet reviews a change the way a test runner tests one. You write down what should be true of your codebase, in plain English, one
page per rule. An agent finishes some work, runs `tenet`, fixes what it finds or says why it is fine, and lands the change.

Those pages are called contracts. Each one gets an AI reviewer of its own, and they all work at the same time. A checker then tries to
disprove what they find, and a coordinator puts the rest together and answers you.

    $ tenet
    3 files changed since main, 5 contracts apply

    ✓ every-file-has-a-home
    ✓ nothing-left-behind
    ✓ no-option-without-a-caller
    ✓ code-reads-as-expected
    ✗ one-way-to-do-each-job

    1  src/mail/send.ts:14  one-way-to-do-each-job
       > for (let attempt = 0; attempt < 3; attempt++) {
       The queue already retries failed jobs three times, so a failing message is now sent up to nine times.
       See src/queue/worker.ts:52: if (job.attempts < MOST_ATTEMPTS) await tryAgain(job);
       Done when: send makes one attempt and reports the failure.

    Fix it, or say why it is fine: tenet reply "1 is fine because ..."

    (9 s, $0.01)

    tenet: 4 kept, 1 broken · +18 -2 lines, 0 copied, perplexity 9.1 (usually 8.4) · tree 4be07d1

## Start

You need git and an [OpenRouter](https://openrouter.ai) key in `OPENROUTER_API_KEY`. Without a key, Tenet writes its questions to a file for a
subagent of your own. [mise](https://mise.jdx.dev) installs it on macOS and on Linux with glibc, as one file that needs nothing else:

    mise use -g github:macromackie/tenet
    cd your-repository
    tenet init               # adds six contracts to start from
    tenet

mise passes over releases that are less than a day old. To have the newest one now, add its version: `tenet@2.2.0`. To pin Tenet for
one repository, leave out `-g`. Without mise, `curl -fsSL https://tenet-contracts.com/install.sh | sh` puts the newest one in
`~/.local/bin`. To run your own copy, use `bun install`, `bun run build` and `bun link` with [Bun](https://bun.sh) 1.5.

Tenet 2 is a new program and does not read what Tenet 1 used: `tenet.toml`, and contracts in `CONTRACT.md` files. Write new contracts, which
are shorter, or pin the version you have.

## Use

| Command | What it does |
| --- | --- |
| `tenet` | Reviews what changed since the main branch, committed or not |
| `tenet reply "<words>"` | Takes your reasons and questions, in your own words, and reviews again |
| `tenet rules <path>` | Shows the contracts that govern a path. Read them before you write |
| `tenet --all <path>` | Reviews the code as it stands |
| `tenet eval <contract> --on <commit>` | Tries a contract on a change that it should have caught, and on others that landed |
| `tenet serve` | Shows the last 50 runs in your browser: what each agent did, how long it took and what it cost |

Put the line that begins with `tenet` in the pull request, with the accepted reasons below it, so that whoever merges sees what was let
through. Its three numbers are counted by code and never fail a change by themselves:

- **Size**, in lines added and removed.
- **Copied**: new lines that repeat code found elsewhere in the repository.
- **Perplexity**: how many choices the next word of the new code seems to have, on average, to a model that has read only this
  repository. Well above "usually" means the change does things its own way.

`tree` names the exact code that was reviewed. After you commit, the number that `git rev-parse HEAD^{tree}` prints begins the same way
if nothing has changed.

It exits with 0 when every contract is kept, 1 when something needs you, and 2 when there is no verdict.

The change, and whatever the reviewers look up around it, is sent to the models named in
[`src/reviewer.ts`](src/reviewer.ts) through OpenRouter.

## Write a contract

A contract is one Markdown file in `.contracts/`, with one rule. This is enough to start:

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    The queue decides whether a failed job runs again. Everything it calls makes one attempt and reports what happened.

    ## Bad

    A loop around the call:

        for (let attempt = 0; attempt < 3; attempt++) await send(mail);

    A retry hidden in an option:

        await fetch(url, { retry: 3 });

`applies` is a path pattern, or a list of them, that starts at the folder holding `.contracts/`. So a package can keep its own. You can also
add `## Why`, `## Good` with the same job done right, and `## Exceptions`. The next run already uses the new rule. When a finding is
wrong, its contract is the first thing to change.

A vague contract gives wrong findings on every change after it, so try it on changes that already landed. Here a branch of a library had
been closed, and its staff could still read what its members borrowed:

    $ tenet eval a-grant-ends-with-its-subject --on a73db06
    Its examples show what they are meant to show.

    a73db06, read 3 times: 1 finding.

    src/branches.ts:36
       > await tx.query("update branches set closed_on = $2 where id = $1", [branchId, today()]);
    src/branches.ts:37
       > await tx.query("update tools set state = 'retired' where branch_id = $1", [branchId]);
       Closing a branch leaves its staff roles active, so staff retain access granted for a branch that
       has closed.
       Found 3 times of 3. Without this contract: 0 of 3.

    Other contracts have 1 finding there, so this one need not say it again:
       src/branches.ts:37  every-write-leaves-an-audit-entry, every-file-has-a-home, one-way-to-do-each-job

    The last 4 other changes to files it governs, read once each: 0 findings.

    If you would not act on one of these findings, or one is missing, edit the contract and run this again. Only its new
    words are asked about.

    (11 s, $0.02)

Tenet only measures. You or your agent choose the words and run it again. Leave out `--on` to try only the examples and the other changes.

## Tell your agents

Copy the three skills to where your agents look for theirs:

- [tenet](skills/tenet/SKILL.md) has the whole loop for landing a change.
- [write-contracts](skills/write-contracts/SKILL.md) turns a problem that got through into a contract that catches the next one.
- [reshape](skills/reshape/SKILL.md) is for finding a better design and moving to it step by step.

## Read more

- [tenet-contracts.com](https://tenet-contracts.com): the same story with pictures.
- [What Tenet is and why](.context/index.md): goals, principles, flows, design and evidence.
- [How well it works](evals/README.md): changes with known answers, and how to run them.
- [Tenet's own contracts](.contracts): the rules this repository keeps, and a good example of how to write one.
