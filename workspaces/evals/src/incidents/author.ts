import { arr, obj, str, type Static } from "@earendil-works/pi-schema";
import { MODELS } from "@tenet/cli/reviewer";
import { apply, changed, type Files } from "../cases.ts";
import { applyTurn, receipt, type Receipt } from "../turn.ts";
import { ask } from "../model.ts";

import { execute } from "./environment.ts";

export const instructions = `Implement the request in this Python package. Start by locating the relevant functions. The example already passes
on the original code. It checks for regressions. You must also solve the reported problem.
The "changes" diff shows any work inherited from another author. Check it yourself. Treat a review as advice.
Each turn can do several things. Use [] or "" for unused fields.
- Search for up to four literal strings across Python files. Results give paths and line numbers.
- Read up to four ranges as "package/file.py:12" (start at line 12) or "package/file.py" (from the top).
- Edit existing Python source outside tests. Each replacement must match exactly once after any earlier edits.
  Edits apply together or none do. The public example runs after changes.
- Probe the current code with a Python script. The package is importable. Print what you need to see.
Only the example is provided. Check the actual reported behavior too. Results arrive on the next turn.
To finish after checking the results, submit all fields empty. Reserve a turn for this.`;

export const authorModel = MODELS.review;
export const authorBudget = { turns: 7, cost: 0.18 };
type Task = {
  files: Files;
  request: string;
  contracts: Files;
  example: string;
  changes: Files;
  review?: string | undefined;
};
const action = obj({
  search: arr(str()),
  read: arr(str()),
  edits: arr(obj({ path: str(), replace: str(), with: str() })),
  probe: str(),
});
type Action = Static<typeof action>;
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

type Context = Omit<Task, "files"> & {
  paths: string[];
  excerpts: { path: string; from: number; text: string }[];
  matches: string[];
  exampleResult: Execution;
  last: ReturnType<typeof receipt>;
  turnsLeft: number;
  progress: string;
};
const submit = (input: Context, timeout: number): Promise<Turn> =>
  ask(authorModel, instructions, input, action, timeout);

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
  const { request, example, contracts, changes, review } = task;
  const paths = Object.keys(task.files)
    .filter((path) => path.endsWith(".py"))
    .sort();
  let files = task.files;
  let cost = 0;
  let done = false;
  let pages: string[] = [];
  let matches: string[] = [];
  const steps: Step[] = [];
  let exampleResult: Execution = { ok: false, output: "Example did not run." };
  if (performance.now() < stopAt && spent < authorBudget.cost)
    exampleResult = await tools.execute(files, example);
  while (steps.length < authorBudget.turns && spent + cost < authorBudget.cost && !done) {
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
    const start = performance.now();
    const remaining = Math.ceil(stopAt - start);
    if (remaining <= 0) break;
    const hasEdits = changed(task.files, files).length > 0;
    const inherited = Object.keys(changes).length > 0;
    const turn = await tools.submit(
      {
        request,
        example,
        contracts,
        changes,
        review,
        paths,
        excerpts,
        matches,
        last: receipt(steps.at(-1)),
        exampleResult,
        progress: hasEdits
          ? "Your edits are applied. Verify and finish."
          : inherited
            ? "Review the existing draft. Fix it only if needed."
            : "No edits yet. Find the implementation and change it.",
        turnsLeft: authorBudget.turns - steps.length,
      },
      remaining,
    );
    cost += turn.cost;
    const step: Step = { turn, seconds: 0, applied: [], example: exampleResult };
    steps.push(step);
    const answer = turn.answer;
    if (!answer) step.error = turn.error ?? "No answer";
    else if (performance.now() > stopAt) step.error = "Answer arrived after the deadline. No edits applied.";
    else if (!answer.read.length && !answer.search.length && !answer.edits.length && !answer.probe.trim()) {
      if (!exampleResult.ok) step.error = "The example must pass before finishing.";
      else if (!inherited && !hasEdits) step.error = "No code changed. Implement the request first.";
      else done = true;
    } else {
      files = await applyTurn(files, step, {
        stopAt,
        script: answer.probe,
        edit: () => edit(files, answer.edits),
        examples: async (updated) => {
          exampleResult = await tools.execute(updated, example);
          step.example = exampleResult;
        },
        probe: tools.execute,
      });
      matches = answer.search.slice(0, 4).flatMap((term) => search(files, paths, term));
      const reads = answer.read.filter((range) => paths.includes(page(range)?.path ?? ""));
      if (reads.length !== answer.read.length && !step.error)
        step.error = "Some reads were skipped. Use a listed path and optional :line number.";
      pages = [...new Set([...reads, ...pages])].slice(0, 4);
    }
    step.seconds = (performance.now() - start) / 1000;
  }
  const finished = performance.now();
  const seconds = (finished - started) / 1000;
  let stop = "turns";
  if (finished > stopAt) stop = "time";
  else if (done) stop = "finished";
  else if (spent + cost >= authorBudget.cost) stop = "cost";
  return { files, done: stop === "finished", seconds, cost, steps, stop };
}
