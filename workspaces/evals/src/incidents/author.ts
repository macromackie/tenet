import { arr, opt, str, type StaticObject } from "@earendil-works/pi-schema";
import { createPatch } from "diff";
import { apply, authorRules, changed, type Files } from "../cases.ts";
import type { Turn } from "../model.ts";
import {
  askEditor,
  askProbe,
  editActions,
  editingInstructions,
  runTurns,
  type receipt,
  type Receipt,
  type ReviewSession,
  type Session,
  type SessionActions,
  sessionBudget,
} from "../turn.ts";
import { execute } from "./environment.ts";

const probeInstructions = `Write probes in plain Python with the standard library and this package. The public example already passes on the original package.
Adapt its imports and calls to reproduce the reported problem. Use assert and include the actual result on failure.`;

const editing = `Implement the request in this Python package.
"changes" shows the diff from the original code. Lines starting with + are already applied.
Search up to four literal strings. Read up to four excerpts per turn, e.g. "package/file.py:12" starts at line 12.
The last twelve excerpts stay open. Consult docs and tests as needed. Listed tests run with the example.
Once you can name the change and how to check it, apply it.
Replace nonempty text in existing .py and .pyi files outside tests. Read the current text before editing.`;
const language = (firstEdit = false) => (firstEdit ? editing : editing + "\n" + probeInstructions);
export const instructions = (firstEdit: boolean) => editingInstructions(language(firstEdit), firstEdit);
export const authorBudget = { turns: 7, cost: 0.18 };
type Task = {
  files: Files;
  request: string;
  contracts?: Files;
  example: string;
  tests?: string | undefined;
  base: Files;
  review?: string | undefined;
  session?: Session | undefined;
  firstEdit?: boolean;
  resume?: { pages: string[]; matches: string[]; steps: Step[] } | undefined;
};
const fields = {
  search: opt(arr(str())),
  read: opt(arr(str())),
  ...editActions,
};
type Action = StaticObject<typeof fields> & SessionActions;
type Execution = Awaited<ReturnType<typeof execute>>;
type Step = Receipt & {
  turn: Turn<Action>;
  seconds: number;
  example: Execution;
};

// A read returns a fixed window. Accept a pasted search result or a range as well as a line.
function page(range: string) {
  const [, path, line] = /^([^:]+)(?::(\d+)\b.*)?$/.exec(range) ?? [];
  const from = Number(line ?? "1");
  if (path && Number.isSafeInteger(from) && from > 0) return { path, from };
}

type Context = Pick<Task, "request" | "contracts" | "example" | "tests" | "review"> &
  Partial<ReturnType<ReviewSession["context"]>> & {
    independent?: boolean;
    firstEdit?: boolean;
    changes: Files;
    paths: string[];
    excerpts: { path: string; from: number; text: string }[];
    matches: string[];
    exampleResult: Execution;
    last: ReturnType<typeof receipt>;
    turnsLeft: number;
    progress: string;
  };
async function submit(input: Context, timeout: number): Promise<Turn<Action>> {
  if (input.independent) return askProbe(probeInstructions, input, timeout);
  return askEditor(language(input.firstEdit), fields, input, timeout);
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

const pythonFile = (path: string) => /^(?:[\w-]+\/)+[\w-]+\.pyi?$/.test(path);

export function editable(files: Files, path: string) {
  return (
    Object.hasOwn(files, path) &&
    pythonFile(path) &&
    !/(?:^|\/)(?:tests?\/|test_|conftest\.py)|_test\.pyi?$/.test(path)
  );
}

function edit(files: Files, edits: NonNullable<Action["edits"]>) {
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
  const { request, example, base, review, session, resume } = task;
  const limits = session || task.firstEdit ? sessionBudget : authorBudget;
  const inherited = changed(base, task.files).length > 0;
  const sources = Object.keys(task.files)
    .filter((path) => pythonFile(path) || /\.(md|rst|toml)$/.test(path))
    .sort();
  const rules = authorRules(
    task.contracts ?? {},
    sources.filter((path) => editable(task.files, path)),
  );
  const rulePaths = new Set(rules.map((rule) => rule.path));
  // An explicit read expands that rule for one turn without evicting source code.
  let opened = new Set<string>();
  let pages = resume?.pages ?? [];
  let matches = resume?.matches ?? [];
  const previous = resume?.steps.at(-1)?.example;
  let exampleResult: Execution = previous ?? { ok: false, output: "Example did not run." };
  if (!previous && performance.now() < stopAt && spent < limits.cost)
    exampleResult = await tools.execute(task.files, example, task.tests);

  const result = await runTurns<Step>({
    base,
    draft: task.files,
    session,
    firstEdit: task.firstEdit,
    prior: resume?.steps,
    limits,
    spent,
    stopAt,
    async ask({ files, turnsLeft, remaining, independent, context, last }) {
      const contracts = Object.fromEntries(
        rules.map(({ path, title, text }) => [
          path,
          opened.has(path) || path === ".contracts/package.md" ? text : title,
        ]),
      );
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
      const edited = changed(base, files);
      const changes: Files = {};
      for (const path of edited) changes[path] = createPatch(path, base[path] ?? "", files[path]!);
      let progress = "No edits yet. Find the implementation and change it.";
      if (edited.length)
        progress = last?.probe
          ? "The diff is applied. last.probe is current even if last.applied is empty. Reuse it unless a specific question remains."
          : "These changes are already applied. Check them before editing.";
      else if (inherited || last?.applied.length)
        progress = "The changes were undone. The files match the original code.";
      const input: Context = {
        request,
        example,
        tests: task.tests,
        ...(rules.length && !independent && { contracts }),
        changes,
        review,
        paths: sources,
        excerpts,
        matches,
        last,
        exampleResult,
        progress,
        turnsLeft,
      };
      if (task.firstEdit) input.firstEdit = true;
      if (independent) {
        input.independent = true;
        input.progress = "Test this draft before seeing any review.";
      } else if (context) Object.assign(input, context);
      const turn = await tools.submit(input, remaining);
      return { turn, seconds: 0, applied: [], example: exampleResult };
    },
    submitError(files) {
      if (!exampleResult.ok) return "Fix the failing public check before finishing.";
      if (!changed(base, files).length) return "No code changed. Implement the request first.";
    },
    edit: (files, answer) => edit(files, answer.edits ?? []),
    async examples(files, step) {
      exampleResult = await tools.execute(files, example, task.tests);
      step.example = exampleResult;
    },
    probe: tools.execute,
    inspect(files, answer, step) {
      matches = (answer.search ?? []).slice(0, 4).flatMap((term) => search(files, sources, term));
      const requested = answer.read ?? [];
      const reads = [];
      opened = new Set();
      for (const range of requested.slice(0, 4)) {
        const path = page(range)?.path;
        if (path && rulePaths.has(path)) opened.add(path);
        else if (path && sources.includes(path)) reads.push(range);
        else step.error ??= "Some reads were skipped. Use a listed path and optional :line number.";
      }
      pages = [...new Set([...reads, ...pages])].slice(0, 12);
    },
  });
  return { ...result, pages, matches, seconds: (performance.now() - started) / 1000 };
}
