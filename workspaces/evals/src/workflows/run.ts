import type { StaticObject } from "@earendil-works/pi-schema";
import type { Snapshot } from "@tenet/cli/git";
import { isContractPath } from "@tenet/cli/contracts";
import { authorRules, callerContract, changedFiles, starterFiles, type Files, withDraft } from "../cases.ts";
import type { Arm } from "../sessions.ts";
import {
  askEditor,
  askProbe,
  editActions,
  finishAttempt,
  runTurns,
  type receipt,
  type Receipt,
  type ReviewSession,
  type Session,
  type SessionActions,
  sessionBudget,
} from "../turn.ts";
import { authorModel, type Turn } from "../model.ts";
import type { Workflow } from "./sets.ts";
import { exercise, failures, patch, type Check, type Task } from "./project.ts";

const probeInstructions = `For a new probe, write a JavaScript function body. Adapt the public examples' calls to the imported app namespace.
Throw an Error with actual and expected results on failure. Return JSON data on success. No host APIs.`;

const instructions = `Finish the request in this small JavaScript repository. Read the relevant files.
"files" shows the current tree. "before" shows original contents only for existing files that still differ from the base.
Restoring a file removes it from "before". The draft may already be correct.
Edit README.md or src/<name>.js. Use an empty match only to create a file.
"failed" lists public examples that still fail.
${probeInstructions}`;
const budget = { turns: 4, seconds: 90, cost: 0.2 };
const starters = starterFiles();
type Answer = StaticObject<typeof editActions> & SessionActions;
export type Editor = (input: Input, timeout: number) => Promise<Turn<Answer>>;
export const edit: Editor = (input, timeout) =>
  input.independent
    ? askProbe(probeInstructions, input, timeout)
    : askEditor(instructions, editActions, input, timeout);
type Advice = { feedback: string; cost: number; seconds: number; unfinished: string[] };
type Review = (snapshot: Snapshot, stopAt: number) => Promise<Advice>;
type Step = Receipt & { turn: Turn<Answer>; seconds: number; failed: string[] };
type Input = {
  independent?: boolean;
  request: string;
  previousRequest?: string;
  files: Files;
  before: Files;
  examples: Check[];
  failed: string[];
  review: string | undefined;
  last: ReturnType<typeof receipt>;
  turnsLeft: number;
} & Partial<ReturnType<ReviewSession["context"]>>;

type Assignment = {
  base: Files;
  draft: Files;
  request: string;
  previousRequest?: string;
  examples: Check[];
  verify: Check[];
  preserve: Check[];
};

export async function attempt(job: Assignment, editor: Editor, help?: Review | Session) {
  const { base, draft, request, examples } = job;
  const session = typeof help === "object" ? help : undefined;
  const limits = session ? sessionBudget : budget;
  const paths = Object.keys(draft).filter((path) => path.startsWith("src/") || path === "README.md");
  const rules = Object.fromEntries(
    authorRules(draft, paths).map(({ path, title }) => [
      path,
      session && (starters[path] === draft[path] || path === ".contracts/callers.md") ? title : draft[path]!,
    ]),
  );
  const started = performance.now();
  const stopAt = started + limits.seconds * 1000;
  const advice =
    typeof help === "function"
      ? await withDraft(base, draft, (snapshot) => help(snapshot, stopAt))
      : undefined;
  const spent = advice?.cost ?? 0;
  let failed = await failures(draft, examples);
  const { files, ...work } = await runTurns<Step>({
    base,
    draft,
    session,
    limits,
    spent,
    stopAt,
    async ask({ files, turnsLeft, remaining, context, last, independent }) {
      // REQUEST.md duplicates the public inputs so reviewers can read them from the checkout.
      const source = Object.fromEntries(
        Object.entries(files).filter(
          ([path]) => !isContractPath(path) && (!session || path !== "REQUEST.md"),
        ),
      );
      const input: Input = {
        request,
        ...(session && job.previousRequest && { previousRequest: job.previousRequest }),
        files: independent ? source : { ...source, ...rules },
        before: changedFiles({ from: files, to: base }),
        examples,
        failed,
        review: advice?.feedback,
        ...(independent && { independent }),
        last,
        turnsLeft,
      };
      if (context) Object.assign(input, context);
      const turn = await editor(input, remaining);
      return { turn, seconds: 0, failed, applied: [] };
    },
    submitError: () => (failed.length ? "The public examples must pass before finishing." : undefined),
    edit: (files, answer) =>
      patch(
        files,
        (answer.edits ?? []).map((e) => [e.path, e.replace, e.with]),
      ),
    async examples(files, step) {
      failed = await failures(files, examples);
      step.failed = failed;
    },
    probe: async (files, script) => ({
      ok: true,
      output: String(JSON.stringify(await exercise(files, script))).slice(0, 800),
    }),
  });
  const checks = await assess(job, files, failed);
  const result = {
    ...work,
    ...checks,
    ...finishAttempt(work.stop, { started, stopAt }, correct(checks)),
    cost: spent + work.cost,
    changes: changedFiles({ from: draft, to: files }),
    advice,
  };
  return { files, result };
}

// For diagnosis, vary only the text the author sees. Measure review time separately.
export async function tryAdvice(job: Assignment, feedback?: string, editor: Editor = edit) {
  const { result } = await attempt(job, (input, timeout) => editor({ ...input, review: feedback }, timeout));
  return result;
}

function withExamples(request: string, examples: Check[]) {
  return `${request}\n\n## Public examples\n\n${JSON.stringify(examples, null, 2)}\n`;
}

export function assignment({ project, task }: Workflow, arm?: Arm) {
  const examples = [...project.examples, task.example];
  const files =
    arm === "alone"
      ? Object.fromEntries(
          Object.entries(project.files).filter(([path]) => !path.split("/").includes(".contracts")),
        )
      : { ...starters, ...project.files };
  const base: Files = { ...files, "REQUEST.md": arm ? withExamples(task.request, examples) : task.request };
  if (arm === "tenet") base[".contracts/callers.md"] = callerContract("src/*.js");
  return {
    base,
    draft: patch(base, task.draft),
    request: task.request,
    examples,
    verify: task.verify,
    preserve: project.preserve,
  };
}

export function publicInput(job: Assignment, task: Task) {
  const { draft, request, examples, base } = job;
  return {
    draft,
    before: changedFiles({ from: draft, to: base }),
    request,
    examples,
    next: { request: task.next.request, example: task.next.example },
  };
}

export async function assess(job: Assignment, files: Files, checked?: string[]) {
  const failed = checked ?? (await failures(files, job.examples));
  const requested = await failures(files, job.verify);
  const lost = await failures(files, job.preserve);
  return { failed, requested, lost };
}

export function correct(checks: Awaited<ReturnType<typeof assess>>) {
  return !checks.failed.length && !checks.requested.length && !checks.lost.length;
}

export function handoff(job: Assignment, task: Task, files: Files): Assignment {
  // Contracts can refer to the earlier request for behavior the new task must preserve.
  const examples = [...job.examples, task.next.example];
  const request = `# Current request\n\n${task.next.request}\n\n# Previous request\n\n${job.request}`;
  const base = { ...files, "REQUEST.md": withExamples(request, examples) };
  return {
    base,
    draft: base,
    request: task.next.request,
    previousRequest: job.request,
    examples,
    verify: task.next.verify,
    preserve: [...job.preserve, ...job.verify],
  };
}

export async function workflow(
  work: Workflow,
  review: Review,
  assistedFirst: boolean,
  editor: Editor = edit,
) {
  const { project, task } = work;
  const job = assignment(work);
  async function runArm(advice?: Review) {
    const first = await attempt(job, editor, advice);
    const next = await attempt(handoff(job, task, first.files), editor);
    return { first: first.result, next: next.result };
  }
  const arms = assistedFirst
    ? { assisted: await runArm(review), alone: await runArm() }
    : { alone: await runArm(), assisted: await runArm(review) };
  return {
    project: project.name,
    name: task.name,
    clean: !task.fix.length,
    assistedFirst,
    input: publicInput(job, task),
    model: editor === edit ? authorModel : undefined,
    budget,
    ...arms,
  };
}

export type Pair = Awaited<ReturnType<typeof workflow>>;
