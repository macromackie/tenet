---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every file has a home

Put each responsibility in the module that owns it. Follow the module map when present.
Add a row for a new responsibility and update it when ownership moves.
Where the map gives no answer, show where the same job already lives. Similar work or
duplicate code alone cannot establish ownership. Check moves even when the lines stay
the same. A forwarding export leaves the work where it was.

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
| `workspaces/cli/src/reviewer.ts` | Verify OpenRouter access and run agents to a typed answer through Pi |
| `workspaces/cli/src/trace.ts` | Writes down what the agents of a run did and when |
| `workspaces/cli/src/eval.ts` | Tries one contract on its own examples and on changes that already landed |
| `workspaces/cli/src/serve.ts` | Serves those records, and the page that shows them, to this machine |
| `workspaces/cli/src/page.html` | The page itself |
| `workspaces/cli/src/measure.ts` | What is counted about a change: size, copies, perplexity and names left over, and the places to look at because of it |
| `workspaces/cli/src/contracts.ts` | Reads contracts and decides which files each one governs |
| `workspaces/cli/src/git.ts` | The change, and the code around it, as they were when the run began |
| `workspaces/cli/build.ts` | Compile the executable in `bin/tenet` |
| `workspaces/evals` | Changes with known answers, and what Tenet makes of them |
| `workspaces/evals/src/cases.ts` | Supply caller contracts and build, freeze and clean up temporary checkouts |
| `workspaces/evals/src/model.ts` | Pin the author model and ask for structured answers |
| `workspaces/evals/src/turn.ts` | Offer valid actions and run both editors through tests, reviews and submission within budget |
| `workspaces/evals/src/parallel.ts` | Validate repetition counts, run trials in parallel and save completed results |
| `workspaces/evals/src/review.ts` | Review drafts in process and find the trace written by either review method |
| `workspaces/evals/src/sessions.ts` | Rotate authors, run the CLI versions, verify each tree, score repairs and decide when to try follow-ups |
| `workspaces/evals/src/wording.ts` | Check when the repository’s plain language contract should block an edit |
| `workspaces/evals/src/stability.ts` | Repeat one review and follow its issues through later edits |
| `workspaces/evals/src/attention.ts` | Measure whether one fault hides another in the first review |
| `workspaces/evals/src/contrasts.ts` | Compare review decisions when one requirement or exception changes |
| `workspaces/evals/src/incidents/cases.ts` | Load and select public repair tasks and verify their independent checks |
| `workspaces/evals/src/incidents/environment.ts` | Fetch a pinned package and run one Python check in isolation |
| `workspaces/evals/src/incidents/author.ts` | Give a Python author search, reads, edits and probes |
| `workspaces/evals/src/incidents/experiment.ts` | Fork a common draft and run independent follow-ups |
| `workspaces/evals/src/incidents/sessions.ts` | Compare two live CLI versions and an unaided author through verified package submission |
| `workspaces/evals/src/incidents/run.ts` | Run or replay a single-review comparison |
| `workspaces/evals/src/incidents/report.ts` | Compare outcomes, cost and time on the same drafts |
| `workspaces/evals/src/sandbox.ts` | Run proposed code in isolation and enforce memory and time limits |
| `workspaces/evals/src/premises.ts` | Check whether an exception holds after an edit and compare the answer with a fresh review |
| `workspaces/evals/src/workflows` | Service examples, draft changes and checks of behavior across two tasks |
| `workspaces/evals/src/workflows/sets.ts` | Register workflows and select cases by set or name |
| `workspaces/evals/src/workflows/project.ts` | Apply edits to source files in memory and check their behavior |
| `workspaces/evals/src/workflows/run.ts` | Manage JavaScript author turns, charge the budget and grade handoffs |
| `workspaces/evals/src/workflows/sessions.ts` | Compare JavaScript submissions and report the results |
| `workspaces/evals/src/workflows/diagnose.ts` | Vary one reviewer input or author message on a known miss |
| `workspaces/evals/src/workflows/prompts.ts` | Compare first reports under different contracts on the same change and its controls |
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

- Ownership may move in stages when a step transfers real work toward a clear destination and keeps callers working.
- Tests, build scripts and generated files may sit where the tools expect them.
