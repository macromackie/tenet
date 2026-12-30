---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every file has a home

Keep each job in the module that owns it. If there’s a module map, follow it.
Add a row for a new job and update it when the job moves.

If the map doesn’t say, show where the same job already lives. Similar or duplicate code
alone can’t tell you who owns it. Check moves even when the code stays the same.
Re-exporting a function leaves the work in the original module.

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
| `workspaces/evals` | Each experiment owns its setup. Helpers belong with the decision they serve. Flag an omission only if it sends a specific change to the wrong module. |
| `workspaces/evals/src/cases.ts` | Prepare drafts and checkouts and select rules for editable files |
| `workspaces/evals/src/model.ts` | Request structured answers and measure what each model call sends and costs |
| `workspaces/evals/src/turn.ts` | Schedule author actions, tests and review within the budget |
| `workspaces/evals/src/parallel.ts` | Run trials concurrently and save results |
| `workspaces/evals/src/review.ts` | Review a draft in process and collect review traces |
| `workspaces/evals/src/sessions.ts` | Alternate authors, run the CLI, score repairs on verified trees and decide when to start follow-ups |
| `workspaces/evals/src/report.ts` | Compare verified results, convergence, time and cost through corrections and follow-ups |
| `workspaces/evals/src/outcomes.ts` | Place checks, edits and reviews on the author’s timeline. Compare paired submissions and flag findings on working code. |
| `workspaces/evals/src/author-report.ts` | Summarize rules, request sizes and timing. Count reopened lines, lookup-only and review-only turns, first probes and reruns. |
| `workspaces/evals/src/sandbox.ts` | Isolate JavaScript execution |
| `workspaces/evals/src/incidents/cases.ts` | Select package tasks and verify expected behavior |
| `workspaces/evals/src/incidents/environment.ts` | Load pinned packages and isolate Python checks |
| `workspaces/evals/src/incidents/author.ts` | Provide Python editing and testing tools and track which lines return to view |
| `workspaces/evals/src/incidents/experiment.ts` | Prepare and grade package attempts, including single-review comparisons and follow-ups |
| `workspaces/evals/src/incidents/sessions.ts` | Run package sessions and offer both authors the same chance to correct failed submissions |
| `workspaces/evals/src/incidents/run.ts` | Run or replay a single-review comparison |
| `workspaces/evals/src/incidents/catches.ts` | Replay a known failure and its repair on the original trees |
| `workspaces/evals/src/incidents/report.ts` | Compare authors and saved runs on the same package drafts |
| `workspaces/evals/src/workflows` | Define service examples and their behavior checks |
| `workspaces/evals/src/workflows/sets.ts` | Register workflows and select cases by set or name |
| `workspaces/evals/src/workflows/project.ts` | Apply and test JavaScript edits |
| `workspaces/evals/src/workflows/run.ts` | Prepare JavaScript assignments and grade handoffs |
| `workspaces/evals/src/workflows/sessions.ts` | Run service sessions with and without Tenet |
| `workspaces/design/ui` | The shared theme, web fonts, code blocks and interactive controls |
| `workspaces/web` | The website’s pages, layout, examples and static build |
| `workspaces/cli/test` | What must stay true whatever the model says |

## Why

Changing how mail gets delivered should take you straight to the mail module.

## Bad

The mail module owns delivery, but billing calls the SMTP client directly.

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
