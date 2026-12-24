---
applies: "**/*.{ts,tsx,mts,js,jsx,mjs,py,rs,go,rb,java,kt,swift,c,h,cc,cpp,cs,php,sh,sql}"
---

# Every file has a home

Each module has one job, listed here. New code goes in the module whose job it is. When a change needs a job that is not
in the table, it adds a row, so that the next person can find it.

| Module | Job |
| --- | --- |
| `src/cli.ts` | Arguments, printed words and exit codes |
| `src/check.ts` | One whole check: who is asked what, all at once and in time |
| `src/coordinator.ts` | The agent that the author talks to: puts findings together, hears replies and spots contracts that clash |
| `src/review.ts` | Asking reviewers, proving what they find, and settling what the author disputes |
| `src/memory.ts` | What is remembered from one run to the next, and one run at a time |
| `src/question.ts` | What a reviewer sees, word for word: its question, and what it looks up or is shown ahead of that |
| `src/reviewer.ts` | Runs one agent to a typed answer. The only code that knows about Pi or a model |
| `src/trace.ts` | Writes down what the agents of a run did and when |
| `src/eval.ts` | Tries one contract on its own examples and on changes that already landed |
| `src/serve.ts` | Serves those records, and the page that shows them, to this machine |
| `src/page.html` | The page itself |
| `src/subagent.ts` | Hands the questions to a subagent when there is no model key |
| `src/measure.ts` | What is counted about a change: size, copies, perplexity and names left over, and the places to look at because of it |
| `src/contracts.ts` | Reads contracts and decides which files each one governs |
| `src/git.ts` | The change, and the code around it, as they were when the run began |
| `evals` | Changes with known answers, and what Tenet makes of them |
| `web` | The website: plain pages, served as they are, with no build step |
| `test` | What must stay true whatever the model says |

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

- Tests, build scripts and generated files may sit where the tools expect them.
