# Tenet

Tenet checks a code change against the rules of your repository. Write each rule in plain English in
a Markdown file under `.contracts/`. Tenet calls these files contracts.

Suppose only the queue should retry a failed job. A new loop in the mail sender can turn three attempts into nine.
Tenet shows the line, explains what can go wrong and tells you what would settle it. When several contracts
point to the same fix, you get one issue number. With a model key, a checker asks whether the proposed
fix would solve the problem and keep the feature working. It can correct the advice under “Done when”.

## Start

Install Tenet with [mise](https://mise.jdx.dev) on macOS or Linux with glibc. You need Git.
For independent review and checking, set `OPENROUTER_API_KEY` to your [OpenRouter](https://openrouter.ai) key.
The models in [reviewer.ts](workspaces/cli/src/reviewer.ts) receive your change and the code they look up.
Without a key, Tenet leaves questions for a fresh agent and labels the result as a subagent review.

    mise use -g github:macromackie/tenet
    cd your-repository
    tenet init               # adds six starter contracts without replacing your files
    tenet rules src/mail     # use a path you plan to change
    # Edit the code.
    tenet

mise skips releases less than a day old by default. To install this release now, run
`mise use -g github:macromackie/tenet@2.4.0`. Leave out `-g` to pin it for one repository. Without mise, `curl -fsSL https://tenet-contracts.com/install.sh | sh` puts the newest one in
`~/.local/bin`. To run your own copy, use `bun install`, `bun run build` and `bun link` with [Bun](https://bun.sh) 1.5.

Tenet 2 is a new program and does not read what Tenet 1 used: `tenet.toml`, and contracts in `CONTRACT.md` files. Write new contracts, which
are shorter, or pin the version you have.

## Finish a review

Use the quoted line to find the cause. Reproduce the failure and check what needs to keep working.
After a fix, run your tests and the command Tenet prints. You can also ask a question or explain an exception.

    tenet reply "I removed the loop. Where do failed jobs retry now?"

A reply checks your latest edits with the same paths and comparison as the last review on this branch.
For example, after `tenet --all src/mail` it checks all of `src/mail` again. Run `tenet` to review the
whole change, including uncommitted files. A review of one path leaves issues elsewhere open for later.

- **Exit 0.** The review passed or the exceptions were accepted. Check which paths and comparison the result covers.
- **Exit 1.** Fix or explain open issues. Without a key, have a fresh agent answer the questions and rerun the printed command.
- **Exit 2.** No verdict. Resume an interrupted review with the printed command. If no contract applies, check `tenet rules <path>`.

Include the summary and accepted reasons in your pull request. The tree ID matches the start of `git rev-parse HEAD^{tree}` if you commit
exactly what Tenet reviewed.

Use `tenet serve` to inspect model calls, timing, cost and code measurements on your machine.
See `tenet --help` for the commands and `tenet --version` for the installed version.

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

Try the rule on a commit that broke it. Tenet checks that a fresh reader understands the examples,
reads that commit three times, and shows what else the rule would flag in recent history.

    tenet eval only-the-queue-retries --on <commit>

Read the findings. If they miss the problem or flag something you would keep, improve the rule and try again.

## Tell your agents

Copy the three skills to where your agents look for theirs:

- [tenet](skills/tenet/SKILL.md) has the whole loop for landing a change.
- [write-contracts](skills/write-contracts/SKILL.md) turns a problem that got through into a contract that catches the next one.
- [reshape](skills/reshape/SKILL.md) is for finding a better design and moving to it step by step.

## Read more

- [tenet-contracts.com](https://tenet-contracts.com): the same story with pictures.
- [What Tenet is and why](.context/index.md): goals, principles, flows, design and evidence.
- [Tenet's own contracts](.contracts): the rules this repository keeps, and a good example of how to write one.

## Working on Tenet

Run `bun install --frozen-lockfile` and `bun run check` at the repository root.

| Folder | What lives here | How to try it from the root |
| --- | --- | --- |
| [CLI](workspaces/cli) | The commands, reviewers, trace viewer and tests | `bun run tenet --help` |
| [Evals](workspaces/evals/README.md) | Compare [real repairs](workspaces/evals/README.md#incidents) and test [the next change](workspaces/evals/README.md#workflows) | `bun run evals --workflows offboard` (uses a paid model key) |
| [Website](workspaces/web/site) | The public guide | Serve `workspaces/web/site` as the site root |

Use [the module map](.contracts/every-file-has-a-home.md) to find the code for a particular decision.
