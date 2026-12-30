# Tenet

Tenet checks a code change against the rules of your repository. Write each rule in plain English
and save it as `.contracts/<name>.md` at the repository or package root. Tenet calls these files contracts.

Suppose only the queue should retry a failed job. A new loop in the mail sender can turn three attempts
into nine. Tenet shows the line, explains the consequence and says what would settle the issue under
“Done when”. You choose the fix. If you remove the loop but swallow the error, the queue loses the job.
The next review can keep the issue number and explain what still needs work.

## Start

Install Tenet with [mise](https://mise.jdx.dev) on macOS or Linux with glibc. You need Git.
Every command except `--help` and `--version` needs an [OpenRouter](https://openrouter.ai) connection
and a valid `OPENROUTER_API_KEY`. Set the key in your environment.
During review, the [models](workspaces/cli/src/reviewer.ts) receive your change, excerpts from files
your contracts link to and any code they look up through OpenRouter. Model calls cost money.

    mise use -g github:macromackie/tenet
    cd your-repository
    tenet init                       # adds starter contracts without replacing yours
    tenet rules src/mail src/queue   # use the paths you plan to change
    # Edit the code.
    tenet

mise skips releases less than a day old by default. To install this release now, run
`mise use -g github:macromackie/tenet@2.10.0`. Leave out `-g` to pin it for one repository.
Without mise, `curl -fsSL https://tenet-contracts.com/install.sh | sh` puts the newest one in
`~/.local/bin`. To build from source, use `bun install --frozen-lockfile`, `bun run build` and `bun link`
with [Bun](https://bun.sh) 1.5.

## Finish a review

Use the supplied rule titles or run `tenet rules <path>`. Tenet reads the full contracts.
Open one if you need an example or exception. If the change already works, leave it alone.

Check what the caller gets. The mail sender should make one request, report failure
to the queue on HTTP 503 and resolve successfully on HTTP 200. Reuse existing tests
and fix known failures.

Start `tenet` when the diff is ready. It reviews a snapshot from the merge base with
the main branch, including uncommitted work. Run your checks alongside it. Write any
remaining tests outside the checkout to keep the diff unchanged. If your task runner
can [launch both jobs](package.json), have it wait for both and fail if either fails.

If several agents contribute, have one review the assembled change while the others
test it. In `since main@1b96c24`, `1b96c24` identifies the merge base. Reuse a pass
only if the base, scope and reviewed tree still match.

Read the report, including `.tenet/issues.txt` if named. Check the scope and accepted
reasons. Verify uncovered files yourself.

- **Exit 0.** Covered files passed. If the whole diff and your tests pass, finish.
  A reply that clears the whole diff counts. Skip a second manual review of the same rules.
  Review any later edits.
- **Exit 1.** Compare “Done when” with the request and contract. Reproduce the reported
  case and check the closest case that should still work. Fix related issues together.
  Rerun `tenet` once alongside those checks and the original test.
  For a question, correction or exception, use `tenet reply` instead. It checks edits too.
- **Exit 2.** No verdict. If no contract applies, check `tenet rules <path>`. Repeating
  the same review won't change coverage. If interrupted, fix the cause and resume
  with the printed command before editing.
  For access errors, check the key, spending limit and model permissions.

If a test fails, isolate the failing case. Check intended changes against the request
and other behavior against the original code. Fix real failures even after a pass.
If advice conflicts, test the disputed case before reversing a fix. Reply with evidence.
Leave unresolved decisions open for the owner.

### Reply to an issue

Several findings can share one fix and one issue number. Suppose issue 1 says the sender
retries both HTTP errors and failed connections. You can dispute just the second claim.

    tenet reply "In 1, send() already reports connection failures on the first attempt."

The checker considers your reason for each finding still open in that issue after edits.
“Narrowed” means part of the finding still stands. Here, remove the extra HTTP retries
and check that both failed connections and HTTP 503s reach the queue.
An exception lasts while its conditions hold.

A reply keeps the last review’s paths and comparison on this branch. After `tenet --all src/mail`,
it checks all of `src/mail` again. Issues elsewhere stay open. After a focused review, run `tenet`
on the whole change before landing.

Upgrading from 2.9.0 or earlier? Tenet keeps earlier findings when it can identify their branch.
If an old filename could mean either `fix/ui` or `fix_ui`, run a fresh review before replying.
If Tenet names an old file, check its open issues and archive it once you've accounted for them.

### Before landing

After committing, compare the reported tree ID with the start of `git rev-parse HEAD^{tree}`.
Review again if they differ. Include the summary and accepted reasons in the pull request,
especially any Tenet could not verify.

## Write a contract

Start with a decision you keep explaining in reviews. Put it in the title so it shows up
in `tenet rules`. Save this example in `.contracts/only-the-queue-retries.md`.

    ---
    applies: src/{queue,mail}/**
    ---

    # Only the queue retries

    Send once and report failures to the queue.
    If both layers try three times, one job can send nine requests.

    ## Bad

        await retry(() => send(message));

    ## Good

        await send(message);

`applies` is a path pattern or a list of patterns relative to the folder holding `.contracts/`.
Use `## Exceptions` for cases the rule leaves alone.
Keep a one-off exception in a reply. Change the contract when the owner wants that decision to apply elsewhere too.

Try the rule on a commit that broke it. Tenet checks that a fresh reader understands the examples,
reads that commit three times, and shows what else the rule would flag in recent history.

    tenet eval only-the-queue-retries --on <commit>

Also try a change you would keep. Adding retries to the sender should fail. Adjusting the
queue's schedule should pass. If the findings get either wrong, revise the rule and try again.

## Review behavior

State what the owner requires in an ordinary contract. You can link to the existing specification
or public tests. Use a path relative to the contract, such as `[membership policy](../docs/access.md)`.
Tenet can show the reviewer and checker short excerpts from the linked files in your repository.
It never fetches remote links or infers requirements from filenames.

Look for a caller the fix could miss. Suppose suspending a membership must block access to that
studio. The app now denies entry. Can the member still enter through an old link? Does the link
work again after restoration? Can they still visit their other studio?

For a one-off request, put the example in a test. If your contracts cover only design, a pass covers
only design.

## Tell your agents

Copy these skills to the directory your agents read. Update those copies separately when you upgrade the CLI.

- [tenet](skills/tenet/SKILL.md) has the whole loop for landing a change.
- [write-contracts](skills/write-contracts/SKILL.md) turns a problem that got through into a contract that catches the next one.
- [reshape](skills/reshape/SKILL.md) is for finding a better design and moving to it step by step.

## Read more

- `tenet --help` lists the commands. `tenet --version` prints the installed version.
- `tenet serve` shows prompt sizes, model calls, timing, cost and code measurements on your machine.
- [tenet-contracts.com](https://tenet-contracts.com): the same story with pictures.
- [What Tenet is and why](.context/index.md): goals, principles, flows, design and evidence.
- [Tenet's own contracts](.contracts): the rules this repository keeps, and a good example of how to write one.

## Working on Tenet

Run `bun install --frozen-lockfile` and `bun run check` at the repository root.
For the final diff, `bun run verify` runs those checks and live review together.
It waits for both and fails if either fails.

| Folder | What lives here | How to try it from the root |
| --- | --- | --- |
| [CLI](workspaces/cli) | The commands, reviewers, trace viewer and tests | `bun run tenet --help` |
| [Evals](workspaces/evals/README.md) | Time [real changes](workspaces/evals/README.md#package-sessions) with and without Tenet | `bun workspaces/evals/src/workflows/sessions.ts offboard --tenet bin/tenet` (requires a build and a paid model key) |
| [UI](workspaces/design/ui) | Shared theme, fonts and website controls | See [the design guide](.context/website.md) |
| [Website](workspaces/web/site) | The public guide | Run `bun run site` and serve `workspaces/web/dist` |

Use [the module map](.contracts/every-file-has-a-home.md) to find the code for a particular decision.
