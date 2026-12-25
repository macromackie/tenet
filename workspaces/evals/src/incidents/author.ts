import { arr, obj, str, type Static } from "@earendil-works/pi-schema";
import { apply, changed, type Files } from "../cases.ts";
import {
  independentInstructions,
  runTurns,
  type receipt,
  type Receipt,
  type ReviewSession,
  type Session,
  sessionActions,
  sessionBudget,
  sessionInstructions,
} from "../turn.ts";
import { ask, authorModel } from "../model.ts";
import { execute } from "./environment.ts";

export const instructions = `Implement the request in this Python package. Start by locating the relevant functions. The example already passes
on the original code. It checks for regressions. You must also solve the reported problem.
The "changes" diff shows only the inherited draft. It stays the same after edits.
Read current excerpts before replacing text. Check the draft yourself. Treat a review as advice.
Each turn can do several things. Use [] or "" for unused fields.
- Search for up to four literal strings across Python files. Results give paths and line numbers.
- Read up to four ranges as "package/file.py:12" (start at line 12) or "package/file.py" (from the top).
- Edit existing Python source outside tests. Each replacement must match exactly once after any earlier edits.
  Edits apply together or none do. The public example runs after changes.
- Probe the current code with a Python script. The package is importable. Print what you need to see.
Only the example is provided. Check the actual reported behavior too. Results arrive on the next turn.
To finish after checking the results, submit all fields empty. Reserve a turn for this.`;

export const authorBudget = { turns: 7, cost: 0.18 };
type Task = {
  files: Files;
  request: string;
  contracts: Files;
  example: string;
  changes: Files;
  review?: string | undefined;
  session?: (Session & { base: Files }) | undefined;
};
const actions = {
  search: arr(str()),
  read: arr(str()),
  edits: arr(obj({ path: str(), replace: str(), with: str() })),
  probe: str(),
};
const action = obj(actions);
const repair = obj({ ...actions, ...sessionActions });
const independent = obj({ probe: str() });
type Action = Static<typeof action> & Partial<Static<typeof repair>>;
type Turn = { cost: number; answer?: Action; error?: string };
type Execution = Awaited<ReturnType<typeof execute>>;
type Step = Receipt<Execution> & {
  turn: Turn;
  seconds: number;
  example: Execution;
};

// A read returns a fixed window. Accept a pasted search result or a range as well as a line.
function page(range: string) {
  const [, path, line] = /^([^:]+)(?::(\d+)\b.*)?$/.exec(range) ?? [];
  const from = Number(line ?? "1");
  if (path && Number.isSafeInteger(from) && from > 0) return { path, from };
}

type Context = Omit<Task, "files" | "session"> &
  Partial<ReturnType<ReviewSession["context"]>> & {
    independent?: boolean;
    paths: string[];
    excerpts: { path: string; from: number; text: string }[];
    matches: string[];
    exampleResult: Execution;
    last: ReturnType<typeof receipt>;
    turnsLeft: number;
    progress: string;
  };
async function submit(input: Context, timeout: number): Promise<Turn> {
  if (input.independent) {
    const prompt = `${independentInstructions}
Write a Python script. Import the package and use print() to show both outcomes.`;
    const turn = await ask(authorModel, prompt, input, independent, timeout);
    if (!turn.answer) return { cost: turn.cost, error: turn.error };
    return { cost: turn.cost, answer: { ...turn.answer, search: [], read: [], edits: [] } };
  }
  if (input.reviewState)
    return ask(authorModel, instructions + "\n" + sessionInstructions, input, repair, timeout);
  return ask(authorModel, instructions, input, action, timeout);
}

function search(files: Files, paths: string[], term: string) {
  const hits: string[] = [];
  for (const path of paths) {
    const lines = files[path]!.split("\n");
    for (const [index, line] of lines.entries()) {
      if (!line.includes(term)) continue;
      hits.push(`${path}:${index + 1} ${line.slice(0, 160)}`);
      if (hits.length === 24) return hits;
    }
  }
  return hits;
}

export function editable(files: Files, path: string) {
  return (
    Object.hasOwn(files, path) &&
    /^(?:[\w-]+\/)+[\w-]+\.py$/.test(path) &&
    !/\/(?:tests?\/|test_|conftest\.py)|_test\.py$/.test(path)
  );
}

function edit(files: Files, edits: Action["edits"]) {
  const next = { ...files };
  for (const change of edits) {
    const path = change.path;
    if (!editable(files, path)) throw new Error(`Edit an existing Python source file outside tests: ${path}`);
    next[path] = apply(next[path]!, [change], path);
  }
  return next;
}

export async function author(task: Task, stopAt: number, spent: number, tools = { submit, execute }) {
  const started = performance.now();
  const { request, example, contracts, changes, review, session } = task;
  const limits = session ? sessionBudget : authorBudget;
  const inherited = Object.keys(changes).length > 0;
  const paths = Object.keys(task.files)
    .filter((path) => path.endsWith(".py"))
    .sort();
  let pages: string[] = [];
  let matches: string[] = [];
  let exampleResult: Execution = { ok: false, output: "Example did not run." };
  if (performance.now() < stopAt && spent < limits.cost)
    exampleResult = await tools.execute(task.files, example);

  const result = await runTurns<Step>({
    base: session?.base ?? task.files,
    draft: task.files,
    session,
    limits,
    spent,
    stopAt,
    async ask({ files, turnsLeft, remaining, independent, context, last }) {
      const excerpts = pages
        .map((range) => page(range)!)
        .map(({ path, from }) => ({
          path,
          from,
          text: files[path]!.split("\n")
            .slice(from - 1, from + 149)
            .join("\n")
            .slice(0, 9000),
        }));
      const edited = changed(task.files, files);
      const input: Context = {
        request,
        example,
        contracts,
        changes,
        review,
        paths,
        excerpts,
        matches,
        last,
        exampleResult,
        progress: edited.length
          ? `Your edits are applied to ${edited.join(", ")}. Read these files for the current text.`
          : inherited
            ? "Review the existing draft. Fix it only if needed."
            : "No edits yet. Find the implementation and change it.",
        turnsLeft,
      };
      if (independent) {
        input.independent = true;
        input.progress = "Test this draft before seeing any review.";
      } else if (context) Object.assign(input, context);
      const turn = await tools.submit(input, remaining);
      return { turn, seconds: 0, applied: [], example: exampleResult };
    },
    submitError(files) {
      if (!exampleResult.ok) return "The example must pass before finishing.";
      if (!session && inherited) return;
      if (!changed(session?.base ?? task.files, files).length)
        return "No code changed. Implement the request first.";
    },
    edit: (files, answer) => edit(files, answer.edits),
    async examples(files, step) {
      exampleResult = await tools.execute(files, example);
      step.example = exampleResult;
    },
    probe: tools.execute,
    inspect(files, answer, step) {
      matches = answer.search.slice(0, 4).flatMap((term) => search(files, paths, term));
      const reads = answer.read.filter((range) => paths.includes(page(range)?.path ?? ""));
      if (reads.length !== answer.read.length && !step.error)
        step.error = "Some reads were skipped. Use a listed path and optional :line number.";
      pages = [...new Set([...reads, ...pages])].slice(0, 4);
    },
  });
  return { ...result, seconds: (performance.now() - started) / 1000 };
}
