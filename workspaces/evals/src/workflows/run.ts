import { arr, bool, obj, str, type Static } from "@earendil-works/pi-schema";
import type { Snapshot } from "@tenet/cli/git";
import { MODELS } from "@tenet/cli/reviewer";
import { changedFiles, starterFiles, type Files, withDraft } from "../cases.ts";
import { applyTurn, receipt, type Receipt } from "../turn.ts";
import { ask } from "../model.ts";
import type { Workflow } from "./sets.ts";
import { exercise, failures, patch, type Check, type Task } from "./project.ts";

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
export const sessionBudget = { turns: 18, seconds: 300, cost: 1 };
const actions = {
  edits: arr(obj({ path: str(), replace: str(), with: str() })),
  probe: str(),
};
const submission = obj(actions);
const repair = obj({ ...actions, reply: str(), retry: bool(), escalate: str() });
const sessionInstructions = `${instructions}
When Tenet is present, edits or a reply trigger one new review. Wait for a pass before submitting.
If a command did not finish, set retry to true alone to repeat it unchanged. Otherwise set it to false.
Without Tenet, leave reply empty and finish once you have checked the work.
Fix related issues together. Check each path to the same result and preserve the cases that already work.
To ask for a failing example or explain an exception, put the issue number
and your reason in reply. You can reply alongside edits. Check earlier messages before reversing a fix.
If a dispute repeats without new evidence, finish independent work and escalate. Use escalate alone
to tell the owner the evidence, the attempted fix and what remains unresolved.
Leave reply and escalate empty when submitting.`;
type Answer = Static<typeof submission> & { reply?: string; retry?: boolean; escalate?: string };
type Turn = { cost: number; answer?: Answer; error?: string };
export type Editor = (input: Input, timeout: number) => Promise<Turn>;
export const edit: Editor = (input, timeout) =>
  input.earlier === undefined
    ? ask(MODELS.review, instructions, input, submission, timeout)
    : ask(MODELS.review, sessionInstructions, input, repair, timeout);
type Advice = { feedback: string; cost: number; seconds: number; unfinished: string[] };
type Review = (snapshot: Snapshot, stopAt: number) => Promise<Advice>;
type Session = {
  review?: (
    files: Files,
    stopAt: number,
    reply: string,
  ) => Promise<{ feedback: string; cost: number; clear: boolean; unfinished?: string[] }>;
};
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
  earlier?: { review: string; reply: string }[];
};

type Assignment = {
  base: Files;
  draft: Files;
  request: string;
  examples: Check[];
  verify: Check[];
  preserve: Check[];
};

function stopReason(done: boolean, timedOut: boolean, spent: boolean) {
  if (timedOut) return "time";
  if (done) return "finished";
  if (spent) return "cost";
  return "turns";
}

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
  let cost = 0;
  let files = draft;
  let feedback: string | undefined;
  function receive(review: Pick<Advice, "cost" | "feedback">) {
    cost += review.cost;
    feedback = review.feedback;
  }
  const earlier: NonNullable<Input["earlier"]> = [];
  let clear = !session?.review;
  let interrupted: string | undefined;
  let stopped: string | undefined;
  async function check(reply: string) {
    if (!session?.review) return;
    clear = false;
    if (cost >= limits.cost || performance.now() >= stopAt) return;
    if (feedback !== undefined) earlier.push({ review: feedback, reply });
    const result = await session.review(files, stopAt, reply);
    receive(result);
    clear = result.clear;
    interrupted = result.unfinished?.length ? reply : undefined;
  }
  if (advice) receive(advice);
  else await check("");
  let failed = await failures(files, examples);
  const steps: Step[] = [];
  let done = false;
  const before = changedFiles({ from: draft, to: base });
  while (steps.length < limits.turns && cost < limits.cost && !done && !stopped) {
    const start = performance.now();
    const remaining = Math.ceil(stopAt - start);
    if (remaining <= 0) break;
    const input: Input = {
      request,
      files,
      before,
      examples,
      failed,
      review: feedback,
      last: receipt(steps.at(-1)),
      turnsLeft: limits.turns - steps.length,
    };
    if (session) input.earlier = earlier;
    const turn = await editor(input, remaining);
    cost += turn.cost;
    const step: Step = { turn, seconds: 0, failed, applied: [] };
    steps.push(step);
    const answer = turn.answer;
    const reply = answer?.reply?.trim() ?? "";
    let command: string | undefined;
    if (!answer) {
      step.error = turn.error ?? "No answer";
    } else if (performance.now() > stopAt) {
      step.error = "The answer arrived after the deadline. No edits or probe ran.";
    } else if (answer.escalate?.trim()) {
      stopped = "owner";
    } else if (answer.retry) {
      if (interrupted === undefined) step.error = "There is no interrupted review to retry.";
      else if (answer.edits.length || answer.probe.trim() || reply) step.error = "Use retry alone.";
      else command = interrupted;
    } else if (reply && !session?.review) {
      step.error = "There is no review to reply to.";
    } else if (!answer.edits.length && !answer.probe.trim() && !reply) {
      done = !failed.length;
      if (done && !clear) stopped = "open";
    } else {
      files = await applyTurn(files, step, {
        stopAt,
        script: answer.probe,
        edit: () => {
          const updated = patch(
            files,
            answer.edits.map((e) => [e.path, e.replace, e.with]),
          );
          if (reply) command = reply;
          return updated;
        },
        examples: async (updated) => {
          failed = await failures(updated, examples);
          step.failed = failed;
        },
        probe: async (updated, script) =>
          String(JSON.stringify(await exercise(updated, script))).slice(0, 800),
      });
    }
    step.seconds = (performance.now() - start) / 1000;
    if (steps.length < limits.turns && (step.applied.length || command !== undefined))
      await check(command ?? "");
  }
  const checks = await assess(job, files, failed);
  const finished = performance.now();
  const seconds = (finished - started) / 1000;
  const timedOut = finished > stopAt;
  const result = {
    ...verdict({ done: done && clear, timedOut }, checks),
    done,
    seconds,
    cost,
    timedOut,
    stop: !timedOut && stopped ? stopped : stopReason(done, timedOut, cost >= limits.cost),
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
    model: editor === edit ? MODELS.review : undefined,
    budget,
    ...arms,
  };
}

export type Pair = Awaited<ReturnType<typeof workflow>>;
