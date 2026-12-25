import { arr, obj, str, type Static } from "@earendil-works/pi-schema";
import type { Snapshot } from "@tenet/cli/git";
import { callerContract, changedFiles, starterFiles, type Files, withDraft } from "../cases.ts";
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
import type { Workflow } from "./sets.ts";
import { exercise, failures, patch, type Check, type Task } from "./project.ts";

const instructions = `Finish the request in this small JavaScript repository. Read all relevant files and contracts.
The files are current. Before shows the previous contents of changed files. The draft may already be correct.
Check any review independently. Preserve working behavior. You may edit README.md and any src/<name>.js.
Each edit replaces exactly one matching substring after previous edits. Use an empty match only to create a file.
Each submission applies all edits together. If one fails, none are applied. The receipt tells you
which files changed and which public examples still fail. Use the current files when retrying.
Optionally send a JS probe to run after the edits using the imported app namespace, e.g. "return Object.keys(app)".
Return JSON data. No host APIs. Leave probe empty to skip.
To finish, submit an empty edits list and an empty probe after the examples pass. Save a turn for this.`;
const budget = { turns: 4, seconds: 90, cost: 0.2 };
const actions = {
  edits: arr(obj({ path: str(), replace: str(), with: str() })),
  probe: str(),
};
const submission = obj(actions);
const repair = obj({ ...actions, ...sessionActions });
const independent = obj({ probe: str() });
type Answer = Static<typeof submission> & Partial<Static<typeof repair>>;
type Turn = { cost: number; answer?: Answer; error?: string };
export type Editor = (input: Input, timeout: number) => Promise<Turn>;
export const edit: Editor = async (input, timeout) => {
  if (input.independent) {
    const prompt = `${independentInstructions}
Write a JavaScript function body using the imported app namespace, e.g. return Object.keys(app);
Use return to pass both outcomes to the runner as a serializable value. No host APIs.`;
    const turn = await ask(authorModel, prompt, input, independent, timeout);
    if (turn.answer) return { cost: turn.cost, answer: { ...turn.answer, edits: [] } };
    return { cost: turn.cost, error: turn.error ?? "No probe" };
  }
  if (input.reviewState)
    return ask(authorModel, instructions + "\n" + sessionInstructions, input, repair, timeout);
  return ask(authorModel, instructions, input, submission, timeout);
};
type Advice = { feedback: string; cost: number; seconds: number; unfinished: string[] };
type Review = (snapshot: Snapshot, stopAt: number) => Promise<Advice>;
type Step = Receipt & { turn: Turn; seconds: number; failed: string[] };
type Input = {
  request: string;
  files: Files;
  before: Files;
  examples: Check[];
  failed: string[];
  review: string | undefined;
  last: ReturnType<typeof receipt>;
  turnsLeft: number;
  independent?: boolean;
} & Partial<ReturnType<ReviewSession["context"]>>;

type Assignment = {
  base: Files;
  draft: Files;
  request: string;
  examples: Check[];
  verify: Check[];
  preserve: Check[];
};

export async function attempt(job: Assignment, editor: Editor, help?: Review | Session) {
  const { base, draft, request, examples } = job;
  const session = typeof help === "object" ? help : undefined;
  const limits = session ? sessionBudget : budget;
  const started = performance.now();
  const stopAt = started + limits.seconds * 1000;
  const advice =
    typeof help === "function"
      ? await withDraft(base, draft, (snapshot) => help(snapshot, stopAt))
      : undefined;
  const spent = advice?.cost ?? 0;
  let failed = await failures(draft, examples);
  const before = changedFiles({ from: draft, to: base });
  const { files, cost, done, steps, stop } = await runTurns<Step>({
    base,
    draft,
    session,
    limits,
    spent,
    stopAt,
    async ask({ files, turnsLeft, remaining, independent, context, last }) {
      const input: Input = {
        request,
        files,
        before,
        examples,
        failed,
        review: advice?.feedback,
        last,
        turnsLeft,
      };
      if (independent) input.independent = true;
      else if (context) Object.assign(input, context);
      const turn = await editor(input, remaining);
      return { turn, seconds: 0, failed, applied: [] };
    },
    submitError: () => (failed.length ? "The public examples must pass before finishing." : undefined),
    edit: (files, answer) =>
      patch(
        files,
        answer.edits.map((e) => [e.path, e.replace, e.with]),
      ),
    async examples(files, step) {
      failed = await failures(files, examples);
      step.failed = failed;
    },
    probe: async (files, script) => String(JSON.stringify(await exercise(files, script))).slice(0, 800),
  });
  const checks = await assess(job, files, failed);
  const finished = performance.now();
  const seconds = (finished - started) / 1000;
  const timedOut = finished > stopAt;
  const result = {
    ...verdict({ done, timedOut }, checks),
    done,
    seconds,
    cost: spent + cost,
    timedOut,
    stop: timedOut ? "time" : stop,
    changes: changedFiles({ from: draft, to: files }),
    steps,
    advice,
  };
  return { files, result };
}

// For diagnosis, vary only the text the author sees. Measure review time separately.
export async function tryAdvice(job: Assignment, feedback?: string, editor: Editor = edit) {
  const { result } = await attempt(job, (input, timeout) => editor({ ...input, review: feedback }, timeout));
  return result;
}

export function assignment({ project, task }: Workflow) {
  const base = { ...starterFiles(), ...project.files, "REQUEST.md": task.request };
  return {
    base,
    draft: patch(base, task.draft),
    request: task.request,
    examples: [...project.examples, task.example],
    verify: task.verify,
    preserve: project.preserve,
  };
}

export function sessionAssignment(work: Workflow): Assignment {
  const job = assignment(work);
  const shared = {
    ".contracts/callers.md": callerContract("src/*.js"),
    "REQUEST.md": `${job.request}\n\n## Public examples\n\n${JSON.stringify(job.examples, null, 2)}\n`,
  };
  return { ...job, base: { ...job.base, ...shared }, draft: { ...job.draft, ...shared } };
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

export function verdict(
  stage: { done: boolean; timedOut: boolean },
  checks: Awaited<ReturnType<typeof assess>>,
) {
  const passed = stage.done && !stage.timedOut && correct(checks);
  return { ...checks, passed };
}

export function handoff(job: Assignment, task: Task, files: Files): Assignment {
  // Contracts can refer to the earlier request for behavior the new task must preserve.
  const base = {
    ...files,
    "REQUEST.md": `# Current request\n\n${task.next.request}\n\n# Previous request\n\n${job.request}\n`,
  };
  return {
    base,
    draft: base,
    request: task.next.request,
    examples: [...job.examples, task.next.example],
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
