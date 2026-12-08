---
name: keepers
description: What a keeper is, the tools and jobs it has, and how its runtime saves, budgets and replays model turns.
governs:
  - worker/keeper/**
  - worker/agent/**
kind: boundary
---

# Keepers

A keeper is the agent responsible for one contract. It is a small, fast model with a saved conversation. The same
runtime in `worker/agent/` also runs the lead and the examiner, which differ only in model, brief and tools.

```ts
/** worker/agent: the only code that talks to a model. */
type RunAgent = (input: {
  role: 'keeper' | 'lead' | 'examiner';
  conversation: string; // storage key, for example "keepers/refunds"
  fork: boolean; // true runs the job in a fork and leaves the base conversation unchanged
  model: string;
  instructions: string;
  message: string;
  tools: readonly Tool[];
  submit: Tool; // the job ends when the model calls this tool with valid arguments
}) => Promise<{ submitted: unknown; costUsd: number; turns: number } | { failed: AgentFailure }>;

/** worker/keeper: what the rest of the worker calls. */
type Keeper = {
  check(input: {
    clauses: readonly string[];
    tree: Tree;
    diff: string | null;
    failures: readonly CheckRun[];
  }): Promise<readonly Decision[]>;
  answer(input: {
    question: string;
    from: 'person' | 'agent' | 'keeper' | 'lead';
  }): Promise<Answer>;
  sharpen(input: {
    clauses: readonly string[];
    feedback: readonly GateFeedback[];
  }): Promise<readonly ProposedCheck[]>;
  maintain(input: {
    reason: 'code_moved' | 'clause_changed';
    diff: string | null;
  }): Promise<Maintenance>;
};
```

## Every contract has exactly one keeper.

Stated by @macromackie on 2026-11-30.

A keeper is appointed when its contract is first drafted, synced or required. Its saved conversation lives at
`keepers/<contract>/` in the state directory. Deleting it loses nothing that matters, because what a keeper must
remember is in `notes.md`.

## A keeper's brief is its `CONTRACT.md`, its `notes.md` and the state of each clause in its receipt.

Derived from the rebuild plan.

The brief also tells the keeper its scope, its governed globs and the five tools. It never contains another contract's
text or another piece's source.

## A keeper has five tools: read, run, write, ask and raise.

Stated by @macromackie on 2026-11-30.

| Tool    | What it does                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------ |
| `read`  | Reads a file by path and line range, lists files by glob, or searches by pattern. Project files only.              |
| `run`   | Runs a command in the sandbox on the project or on a named case. Returns the exit code and the tail of the output. |
| `write` | Writes a file under `assets/checks/` or `assets/notes.md` of its own contract.                                     |
| `ask`   | Asks another contract's keeper a question and gets its answer.                                                     |
| `raise` | Raises a question for a person, with options.                                                                      |

`read` refuses paths outside the project, `.git`, the state directory and files named `.env*`. A single read returns at
most 400 lines, and a search at most 100 matches.

## A keeper writes only under `assets/checks/` and `assets/notes.md` of its own contract.

Derived from the rebuild plan.

It cannot write its receipt, its cases, its questions file, its `CONTRACT.md`, another contract's files or project
source. Those belong to the CLI, the examiner and the lead.

## A keeper does four jobs, check, answer, sharpen and maintain, and each ends with one typed submission.

Derived from the rebuild plan.

| Job      | The message it gets                                | It submits                                                                                                            |
| -------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Check    | "Here is a change. Does your contract still hold?" | For each clause: a state, a one-sentence reason and findings.                                                         |
| Answer   | Any question.                                      | A verdict of `yes`, `no`, `depends` or none, the answer text, the clauses and evidence it rests on, and a suggestion. |
| Sharpen  | "Write yourself faster checks."                    | The check commands it wrote, with their files. A clause may get none.                                                 |
| Maintain | "The code moved" or "a clause changed."            | What it updated: checks, notes, and a proposed `governs` when paths moved.                                            |

A submission that does not match its schema is returned to the model as a tool error, and the model may try again. A job
that ends without a valid submission yields `unverified` with reason `keeper_error`.

Sharpen and maintain both tell the keeper what a check may assume, in one shared text:

- A check tests what the sentence says, not how the code is written today. It must still pass after any change that
  keeps the sentence true: a helper moved to a new file, a renamed local, another way to compute the same value.
- Run the behavior on inputs where that is possible. Match source text only for what the sentence itself names.
- Do not list today's files, imports or names as the only ones allowed, unless the sentence lists them.
- Do not swap a value inside the code for a marker and then demand that the marker comes out, unless the sentence
  requires that path.
- Prefer the project's own objects and test helpers to a stand-in you write. A stand-in you write breaks when the code
  calls something new.
- Exit 1 only when the check saw the sentence broken. When the check cannot do its work, exit 2: that reports an error,
  not a violation. In Python an uncaught exception exits 1, so catch it at the top and exit 2.
- When no command can decide a clause without such a guess, submit no check for that clause: a reading decides it.

A finding is `{ path, line, column?, end_line?, end_column?, label, observed?, expected?, fix? }`. `path` is relative
to the project root and lines are 1-based. `fix` is `{ summary, edits }` with the edit shape of a case.

## A keeper that explains a failing check reports a span, what was observed against what was expected, and a fix only if the fix makes the failing check pass.

Derived from the rebuild plan.

Nothing in a diagnostic is taken on trust. The worker applies the proposed fix to a copy, reruns the failing check, and
drops the fix when the check still fails. It drops a span that does not lie in a governed file.

The keeper is woken once per contract for all its listed checks that exited 1. For each one it decides whether the code
breaks the sentence or the check is at fault: the check died, its stand-in lacks what the code now calls, or it demands
a shape the sentence does not require. When the code breaks the sentence, it submits `violated` with a span. When the
check is at fault, it submits `unverified` and says in its one sentence what is wrong with the check. The clause is then
`unverified` with reason `check_error`, and the report shows that sentence. A keeper that cannot tell submits
`violated`.

The clause never becomes `holds` this way. A reading that no exam has passed cannot clear a clause, but it can decline
to raise an alarm, so a `holds` here counts as "the check is at fault". A job that fails, or no model or budget, leaves
the clause `violated` with the tail of the check's output.

## A keeper that was asked by another keeper cannot ask a third.

Derived from the rebuild plan.

A question travels one hop, so it cannot fan out without bound. `ask` is absent from the tools of a keeper that is
answering a keeper. A keeper asks its neighbors instead of reading their source.

## Each job runs in a fork of the keeper's saved conversation, so parallel jobs on one keeper never mix.

Derived from the rebuild plan.

Each question stands alone. The base conversation holds only the brief.

## What a keeper should remember goes into `notes.md`, which is committed and reviewed.

Stated by @macromackie on 2026-11-30.

`notes.md` has three optional sections, in this order: `## Scope` (local scope and exceptions), `## Answers` (one item
per answer from a person: the date, who, the question and the answer) and `## Learned` (facts about the code that save a
future read). The keeper may rewrite `## Learned`. Only the CLI appends to `## Answers`. The file stays under 16 KiB.

## No model request starts once the run's dollar budget is spent.

Derived from the rebuild plan.

One budget covers every agent in a run. Cost is read from the provider's reported usage for each turn. A request whose
cost is unknown counts as the model's listed price for its tokens. Jobs that could not start report reason `budget`.

## A killed run resumes without paying twice for a finished model turn.

Derived from the rebuild plan.

Every model turn and tool result is saved before it is used. Starting the same command again continues from the saved
state in `runs/<run>/`, where `<run>` is the hash of the job, its payload and the contract hashes.

## With `TENET_REPLAY` set to a folder, every model turn comes from a recording and no network request is made.

Derived from the rebuild plan.

A recording is one JSON file per conversation: `{ "model", "turns": [{ "text", "calls": [{ "tool", "arguments" }] }] }`.
The file for conversation `keepers/refunds` and job `check` is `<folder>/keepers/refunds/check.json`. A turn that is asked
for and not recorded fails the job with a message that names the missing file. This is how every test without a model
key runs the whole loop.

## Only `worker/agent/` talks to a model, and it reaches the provider through one base URL and one key.

Derived from the rebuild plan.

The base URL is `OPENROUTER_BASE_URL`, or `https://openrouter.ai/api/v1`. The key is `OPENROUTER_API_KEY`. The agent
runtime wraps `@earendil-works/pi-durable` behind this one folder, so the rest of the worker never imports it.

## Many keepers run at once, bounded by one concurrency limit.

Derived from the rebuild plan.

The default limit is 16 jobs at a time. Results are reported in contract order, whatever order they finish in.
