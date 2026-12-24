import { arr, obj, str, type Static } from "@earendil-works/pi-schema";
import type { Snapshot } from "@tenet/cli/git";
import { MODELS } from "@tenet/cli/reviewer";
import { changedFiles, starterFiles, type Files, withDraft } from "../cases.ts";
import { applyTurn, receipt, type Receipt } from "../turn.ts";
import { ask } from "../model.ts";
import { delivery } from "./delivery.ts";
import { ledger } from "./ledger.ts";
import { warehouse } from "./warehouse.ts";
import { studio } from "./studio.ts";
import { exercise, failures, patch, type Check, type Project, type Task } from "./project.ts";

export const workflows = [delivery, studio, ledger, warehouse].flatMap((project) =>
  project.tasks.map((task) => ({ project, task })),
);
type Workflow = { project: Project; task: Task };

export function findWorkflow(name: string) {
  const work = workflows.find((w) => w.task.name === name);
  if (!work) throw new Error(`Unknown workflow: ${name}`);
  return work;
}

const instructions = `Finish the request in this small JavaScript repository. Read all relevant files and contracts.
The files are current. Before shows the previous contents of changed files. The draft may already be correct.
Check any review independently. Preserve working behavior. You may edit any src/<name>.js.
Each edit replaces exactly one matching substring after previous edits. Use an empty match only to create a file.
Each submission applies all edits together. If one fails, none are applied. The receipt tells you
which files changed and which public examples still fail. Use the current files when retrying.
Optionally send a JS probe to run after the edits using the imported app namespace, e.g. "return Object.keys(app)".
Return JSON data. No host APIs. Leave probe empty to skip.
To finish, submit an empty edits list and an empty probe after the examples pass. Save a turn for this.`;
const budget = { turns: 4, seconds: 90, cost: 0.2 };
const submission = obj({
  edits: arr(obj({ path: str(), replace: str(), with: str() })),
  probe: str(),
});
type Turn = { cost: number; answer?: Static<typeof submission>; error?: string };
export type Editor = (input: Input, timeout: number) => Promise<Turn>;
const edit: Editor = (input, timeout) => ask(MODELS.review, instructions, input, submission, timeout);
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
};

type Assignment = {
  base: Files;
  draft: Files;
  request: string;
  examples: Check[];
  verify: Check[];
  preserve: Check[];
};

function stopReason(done: boolean, timedOut: boolean, cost: number) {
  if (timedOut) return "time";
  if (done) return "finished";
  if (cost >= budget.cost) return "cost";
  return "turns";
}

async function attempt(job: Assignment, editor: Editor, review?: Review) {
  const { base, draft, request, examples } = job;
  const started = performance.now();
  const stopAt = started + budget.seconds * 1000;
  const advice = review ? await withDraft(base, draft, (snapshot) => review(snapshot, stopAt)) : undefined;
  let cost = advice?.cost ?? 0;
  let files = draft;
  let failed = await failures(files, examples);
  const steps: Step[] = [];
  let done = false;
  const before = changedFiles({ from: draft, to: base });
  while (steps.length < budget.turns && cost < budget.cost && !done) {
    const start = performance.now();
    const remaining = Math.ceil(stopAt - start);
    if (remaining <= 0) break;
    const turn = await editor(
      {
        request,
        files,
        before,
        examples,
        failed,
        review: advice?.feedback,
        last: receipt(steps.at(-1)),
        turnsLeft: budget.turns - steps.length,
      },
      remaining,
    );
    cost += turn.cost;
    const step: Step = { turn, seconds: 0, failed, applied: [] };
    steps.push(step);
    const answer = turn.answer;
    if (!answer) {
      step.error = turn.error ?? "No answer";
    } else if (performance.now() > stopAt) {
      step.error = "The answer arrived after the deadline. No edits or probe ran.";
    } else if (!answer.edits.length && !answer.probe.trim()) {
      done = !failed.length;
    } else {
      files = await applyTurn(files, step, {
        stopAt,
        script: answer.probe,
        edit: () =>
          patch(
            files,
            answer.edits.map((e) => [e.path, e.replace, e.with]),
          ),
        examples: async (updated) => {
          failed = await failures(updated, examples);
          step.failed = failed;
        },
        probe: async (updated, script) =>
          String(JSON.stringify(await exercise(updated, script))).slice(0, 800),
      });
    }
    step.seconds = (performance.now() - start) / 1000;
  }
  const checks = await assess(job, files, failed);
  const finished = performance.now();
  const seconds = (finished - started) / 1000;
  const timedOut = finished > stopAt;
  const result = {
    ...verdict({ done, timedOut }, checks),
    done,
    seconds,
    cost,
    timedOut,
    stop: stopReason(done, timedOut, cost),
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

export function verdict(
  stage: { done: boolean; timedOut: boolean },
  checks: Awaited<ReturnType<typeof assess>>,
) {
  const passed =
    stage.done && !stage.timedOut && !checks.failed.length && !checks.requested.length && !checks.lost.length;
  return { ...checks, passed };
}

export function handoff(job: Assignment, task: Task, files: Files): Assignment {
  return {
    base: files,
    draft: files,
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
    model: editor === edit ? MODELS.review : undefined,
    budget,
    ...arms,
  };
}

export type Pair = Awaited<ReturnType<typeof workflow>>;
