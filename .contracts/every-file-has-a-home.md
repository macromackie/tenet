---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every file has a home

Give each responsibility one owner. Put new behavior beside the code responsible for it. When a module map exists,
use it to check the destination of each move, even if no line changed. Add a row for a new responsibility.
Update the map when ownership moves.

| Module | Job |
| --- | --- |
| `workspaces/cli/src/cli.ts` | Arguments, printed words and command errors |
| `workspaces/cli/src/plan.ts` | Select files and assign each contract its share of a frozen change |
| `workspaces/cli/src/check.ts` | Run the plan to a deadline and decide the review result and exit code |
| `workspaces/cli/src/findings.ts` | Track a finding from first report through a fix, dismissal or accepted reason |
| `workspaces/cli/src/coordinator.ts` | The agent that the author talks to: puts findings together, hears replies and spots contracts that clash |
| `workspaces/cli/src/review.ts` | Ask reviewers and checkers for evidence and verdicts |
| `workspaces/cli/src/memory.ts` | What is remembered from one run to the next, and one run at a time |
| `workspaces/cli/src/question.ts` | What a reviewer sees, word for word: its question, and what it looks up or is shown ahead of that |
| `workspaces/cli/src/reviewer.ts` | Runs one agent to a typed answer. The only part of the CLI that talks to Pi |
| `workspaces/cli/src/trace.ts` | Writes down what the agents of a run did and when |
| `workspaces/cli/src/eval.ts` | Tries one contract on its own examples and on changes that already landed |
| `workspaces/cli/src/serve.ts` | Serves those records, and the page that shows them, to this machine |
| `workspaces/cli/src/page.html` | The page itself |
| `workspaces/cli/src/subagent.ts` | Hands the questions to a subagent when there is no model key |
| `workspaces/cli/src/measure.ts` | What is counted about a change: size, copies, perplexity and names left over, and the places to look at because of it |
| `workspaces/cli/src/contracts.ts` | Reads contracts and decides which files each one governs |
| `workspaces/cli/src/git.ts` | The change, and the code around it, as they were when the run began |
| `workspaces/cli/build.ts` | Compile the executable in `bin/tenet` |
| `workspaces/evals` | Changes with known answers, and what Tenet makes of them |
| `workspaces/evals/src/cases.ts` | Build, freeze and clean up temporary checkouts for evaluation |
| `workspaces/evals/src/turn.ts` | Apply an author’s edits, check examples and return the result of a probe |
| `workspaces/evals/src/parallel.ts` | Run a bounded number of trials and save completed results |
| `workspaces/evals/src/review.ts` | Review a fresh draft and capture the trace before removing the checkout |
| `workspaces/evals/src/wording.ts` | Check when the repository’s plain language contract should block an edit |
| `workspaces/evals/src/stability.ts` | Repeat one review and follow its issues through later edits |
| `workspaces/evals/src/incidents/cases.ts` | Load public repair tasks and verify their independent checks |
| `workspaces/evals/src/incidents/environment.ts` | Fetch a pinned package and run one Python check in isolation |
| `workspaces/evals/src/incidents/author.ts` | Give a Python author search, reads, edits and probes |
| `workspaces/evals/src/incidents/experiment.ts` | Fork a common draft and run independent follow-ups |
| `workspaces/evals/src/incidents/run.ts` | Select incidents and run or replay a comparison |
| `workspaces/evals/src/incidents/report.ts` | Compare outcomes, cost and time on the same drafts |
| `workspaces/evals/src/sandbox.ts` | Run proposed code in isolation and enforce memory and time limits |
| `workspaces/evals/src/workflows` | Service examples, draft changes and checks of behavior across two tasks |
| `workspaces/evals/src/workflows/project.ts` | Apply edits to source files in memory and check their behavior |
| `workspaces/evals/src/workflows/run.ts` | Give each author a budget, hand off its files and decide whether each task passed |
| `workspaces/evals/src/workflows/diagnose.ts` | Vary one reviewer input or author message on a known miss |
| `workspaces/evals/src/workflows/replay.ts` | Rerun the checks on saved edits |
| `workspaces/evals/src/report.ts` | Compare the two results and report elapsed time |
| `workspaces/web` | The website: plain pages, served as they are, with no build step |
| `workspaces/cli/test` | What must stay true whatever the model says |

## Why

When a job has one home, finding the code takes one guess.

## Bad

Sending mail is the job of `src/mail`:

    // src/billing/invoice.ts, whose job is to work out what a customer owes
    export async function sendInvoiceEmail(invoice: Invoice) {
      await smtp.send({ to: invoice.email, body: render(invoice) });
    }

## Good

    // src/billing/invoice.ts
    await mail.send(invoice.email, invoiceMessage(invoice));

## Exceptions

- Ownership may move to a different module, including in stages with a clear destination.
- Tests, build scripts and generated files may sit where the tools expect them.
