import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arr, bool, obj, str, type Static } from "@earendil-works/pi-schema";
import { startingContracts } from "@tenet/cli/cli";
import { freeze } from "@tenet/cli/git";
import { MODELS } from "@tenet/cli/reviewer";
import { applyChanges, startChange } from "../cases.ts";
import { ask } from "../model.ts";
import { delivery } from "./delivery.ts";
import { ledger } from "./ledger.ts";
import { warehouse } from "./warehouse.ts";
import { studio } from "./studio.ts";
import { exercise, failures, patch, type Check, type Files, type Project, type Task } from "./project.ts";

export const workflows = [delivery, studio, ledger, warehouse].flatMap((project) =>
  project.tasks.map((task) => ({ project, task })),
);
type Workflow = { project: Project; task: Task };

const instructions = `Finish the request in this small JavaScript repository. Read all relevant files and contracts.
The files are current. Before shows the previous contents of changed files. The draft may already be correct.
Check any review independently. Preserve working behavior. You may edit any src/<name>.js.
Each edit replaces exactly one matching substring after previous edits. Use an empty match only to create a file.
Public examples run after every submission. To investigate, optionally run a JS probe using the imported app
namespace, e.g. "return Object.keys(app)". No host APIs. Return JSON data. Leave probe empty to skip.
Set done when ready to ship, including when no changes are needed. Failed examples allow another try.`;
const submission = obj({
  edits: arr(obj({ path: str(), replace: str(), with: str() })),
  probe: str(),
  done: bool(),
});
type Turn = { cost: number; answer?: Static<typeof submission>; error?: string };
type Editor = (input: Input, timeout: number) => Promise<Turn>;
const edit: Editor = (input, timeout) => ask(MODELS.review, instructions, input, submission, timeout);
type Advice = { feedback: string; cost: number; seconds: number; unfinished: string[] };
type Review = (snapshot: ReturnType<typeof freeze>, stopAt: number) => Promise<Advice>;
type Step = { turn: Turn; seconds: number; error?: string; probe?: string; failed: string[] };
type Input = {
  request: string;
  files: Files;
  before: Files;
  examples: Check[];
  failed: string[];
  review: string | undefined;
  previous: Step[];
  turnsLeft: number;
};

function changed(before: Files, after: Files) {
  return Object.keys(after).filter((path) => before[path] !== after[path]);
}

// Only the trusted starting patch goes to disk. Model edits live in memory.
async function inspect(base: Files, draft: Files, review: Review, stopAt: number) {
  const root = mkdtempSync(join(tmpdir(), "tenet-workflow-"));
  try {
    applyChanges(root, base);
    startChange(root, draft);
    using snapshot = freeze(root);
    return await review(snapshot, stopAt);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

type Assignment = {
  base: Files;
  draft: Files;
  request: string;
  examples: Check[];
  verify: Check[];
  preserve: Check[];
};

async function attempt(job: Assignment, editor: Editor, review?: Review) {
  const { base, draft, request, examples } = job;
  const started = performance.now();
  const stopAt = started + 90_000;
  const advice = review ? await inspect(base, draft, review, stopAt) : undefined;
  let cost = advice?.cost ?? 0;
  let files = draft;
  let failed = await failures(files, examples);
  const steps: Step[] = [];
  let done = false;
  const before = Object.fromEntries(changed(base, draft).map((path) => [path, base[path]!]));
  while (steps.length < 4 && cost < 0.2 && !done) {
    const start = performance.now();
    const remaining = Math.floor(stopAt - start);
    if (remaining <= 0) break;
    const turn = await editor(
      {
        request,
        files,
        before,
        examples,
        failed,
        review: advice?.feedback,
        previous: [...steps],
        turnsLeft: 4 - steps.length,
      },
      remaining,
    );
    cost += turn.cost;
    const step: Step = { turn, seconds: 0, failed };
    steps.push(step);
    const answer = turn.answer;
    if (!answer) {
      step.error = turn.error ?? "No answer";
    } else if (performance.now() > stopAt) {
      step.error = "The answer arrived after the deadline. No edits or probe ran.";
    } else {
      try {
        files = patch(
          files,
          answer.edits.map((e) => [e.path, e.replace, e.with]),
        );
        failed = step.failed = await failures(files, examples);
        if (answer.probe)
          step.probe = String(JSON.stringify(await exercise(files, answer.probe))).slice(0, 800);
        done = answer.done && !failed.length;
      } catch (error) {
        step.error = String(error).slice(0, 300);
      }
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
    changes: Object.fromEntries(changed(draft, files).map((path) => [path, files[path]!])),
    steps,
    advice,
  };
  return { files, result };
}

export function assignment({ project, task }: Workflow) {
  const contracts = Object.fromEntries(
    Object.entries(startingContracts()).map(([name, text]) => [`.contracts/${name}.md`, text]),
  );
  const base = { ...contracts, ...project.files, "REQUEST.md": task.request };
  return {
    base,
    draft: patch(base, task.draft),
    request: task.request,
    examples: [...project.examples, task.example],
    verify: task.verify,
    preserve: project.preserve,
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
  return { project: project.name, name: task.name, clean: !task.fix.length, assistedFirst, ...arms };
}

export type Pair = Awaited<ReturnType<typeof workflow>>;
