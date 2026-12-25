# Tenet

Tenet checks a code change against the rules of your repository. Write each rule in plain English in
a Markdown file under `.contracts/`. Tenet calls these files contracts.

Suppose only the queue should retry a failed job. A new loop in the mail sender can turn three attempts
into nine. Tenet shows the line, explains the consequence and says what would settle the issue under
“Done when”. You choose the fix. If you remove the loop but swallow the error, the queue loses the job.
The next review can keep the issue number and explain what still needs work.

## Start

Install Tenet with [mise](https://mise.jdx.dev) on macOS or Linux with glibc. You need Git.
Every command except `--help` and `--version` needs an [OpenRouter](https://openrouter.ai) connection
and a valid `OPENROUTER_API_KEY`. Set the key in your environment before running `tenet init`.
During review, the [models](workspaces/cli/src/reviewer.ts) receive your change, excerpts from files
your contracts link to and any code they look up through OpenRouter. Model calls cost money.

    mise use -g github:macromackie/tenet
    cd your-repository
    tenet init               # adds six starter contracts without replacing your files
    tenet rules src/mail     # use a path you plan to change
    # Edit the code.
    tenet

mise skips releases less than a day old by default. To install this release now, run
`mise use -g github:macromackie/tenet@2.7.0`. Leave out `-g` to pin it for one repository.
Without mise, `curl -fsSL https://tenet-contracts.com/install.sh | sh` puts the newest one in
`~/.local/bin`. To build from source, use `bun install --frozen-lockfile`, `bun run build` and `bun link`
with [Bun](https://bun.sh) 1.5.

Tenet 2 reads rules in `.contracts/*.md`. If you use Tenet 1 with `tenet.toml` and `CONTRACT.md` files,
write new contracts or pin the version you have.

## Finish a review

Run `tenet` for the whole change since the merge base with the main branch, including uncommitted work.
Before reading the report, pick a case likely to break your change and a nearby case that should still
work. If the server always returns 503, the queue should stop after three requests. An immediate
success should take just one. Run these checks while Tenet works if they leave the reviewed files
unchanged.

An independent checker challenges findings. Findings that one edit settles can share an issue number.
Read the whole report before editing. If Tenet names `.tenet/issues.txt`, open it for the full list.
Compare the findings with your test results and trace the same decision through other paths. Does
the queue still retry if the connection fails before the server responds? Fix related problems
together and test the whole repair.

Run `tenet` again or use `tenet reply` to check the edits, ask questions and explain exceptions in one run.

    tenet reply "I removed the loop. Where do failed jobs retry now?"

A reply keeps the last review’s paths and comparison on this branch. After `tenet --all src/mail`,
it checks all of `src/mail` again. Issues elsewhere stay open. After a focused review, run `tenet` for
the whole change before landing.

Use the issue numbers you saw. A checker considers your reason for each finding still open after the
edits. A fix removes the problem. An accepted exception allows it under the conditions you explained.
A new caller or a change to a rule can invalidate that reason.

Once the whole change passes and you have verified the request, finish. If nothing changed,
Tenet can reuse its answers. An earlier pass does not cover later edits.

After an edit, Tenet checks the repair and the full selected diff. A late finding can point to a
regression, a changed assumption or a real violation the earlier review missed. Check the evidence
and keep the original fix working. If a dispute repeats, ask once for a concrete example or explain
the exception. If the answer adds nothing that changes the fix, leave the issue open. Show the owner
the evidence, what you tried and the decision you need. Continue independent work.

- **Exit 0.** Check the scope, uncovered files and any exceptions. Verify the original request separately.
- **Exit 1.** Fix or explain open issues. If the review was interrupted, resume with the printed command.
- **Exit 2.** No verdict. Check the reported problem, such as a missing key or connection. For interrupted
  reviews, run the printed command. If no contract applies, check `tenet rules <path>`.

Include the summary and accepted reasons in your pull request. The tree ID matches the start of `git rev-parse HEAD^{tree}` if you commit
exactly what Tenet reviewed.

Use `tenet serve` to inspect model calls, timing, cost and code measurements on your machine.
See `tenet --help` for the commands and `tenet --version` for the installed version.

## Write a contract

For example, save this rule in `.contracts/only-the-queue-retries.md`.

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    The queue decides whether a failed job runs again. Everything it calls makes one attempt and reports what happened.

    ## Why

    If both the queue and sender try three times, one failed delivery sends nine requests.

    ## Bad

    A loop around the call:

        for (let attempt = 0; attempt < 3; attempt++) await send(mail);

    A retry hidden in an option:

        await fetch(url, { retry: 3 });

`applies` is a path pattern or a list of patterns relative to the folder holding `.contracts/`.
Add `## Good` to show the same job done right and `## Exceptions` to name cases the rule leaves alone.
Keep a one-off exception in a reply. Change the contract when the owner wants that decision to apply elsewhere too.

Try the rule on a commit that broke it. Tenet checks that a fresh reader understands the examples,
reads that commit three times, and shows what else the rule would flag in recent history.

    tenet eval only-the-queue-retries --on <commit>

Read the findings. If they miss the problem or flag something you would keep, improve the rule and try again.

## Review behavior

State what the owner requires in an ordinary contract. You can link to the existing specification
or public tests. Use a path relative to the contract, such as `[membership policy](../docs/access.md)`.
Tenet can show the reviewer and checker short excerpts from the linked files in your repository.
It never fetches remote links or infers requirements from filenames.

Suppose suspending a membership must block access to that studio. Tenet asks reviewers to trace
other routes even if the timeline correctly denies access. Can the member still open a link issued
before suspension? Does it work again after restoration? Can they still visit their other studio?

For a one-off request, put the example in a test. If your contracts cover only design, a pass covers
only design.

## Tell your agents

Copy these skills to the directory your agents read.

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
