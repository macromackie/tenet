import { MODELS } from "@tenet/cli/reviewer";
import { callerContract, changedFiles, type Files, starterFiles, withDraft } from "../cases.ts";
import { review } from "../review.ts";
import { authorModel } from "../model.ts";
import { finishAttempt, sessionBudget, sessionOptions, type Session } from "../turn.ts";
import { author, authorBudget, editable, instructions } from "./author.ts";
import { type Case, partial, upstream, verify } from "./cases.ts";
import { execute, loadSource, references } from "./environment.ts";

const python = "**/*.{py,pyi}";
const starters = starterFiles();

export function contractsFor(task: Case, mode: "session" | "single"): Files {
  const rules = task.contract ? { ".contracts/package.md": task.contract } : starters;
  if (task.review) return rules;
  const callers = mode === "session" ? callerContract(python) : callerContract(python, "REQUEST.md");
  return { ...rules, ".contracts/callers.md": callers };
}

const limit = 150_000;

function startAttempt(ms: number) {
  const started = performance.now();
  return { started, stopAt: started + ms };
}

type Outcome = Awaited<ReturnType<typeof attempt>>["result"];
export type Capture = Omit<Awaited<ReturnType<typeof author>>, "files">;
export type Pair = {
  name: string;
  repo: string;
  before: string;
  request: string;
  inputs: string;
  assistedFirst: boolean;
  partial?: boolean;
  model: typeof authorModel;
  draft: Outcome;
  alone: Outcome;
  assisted: Outcome;
};

// Pin a captured author's view to its edit. A stale window of reads changes the next turn.
export function inputs(task: Case, handoff?: { changes: Files; capture: Capture }) {
  const rules = handoff ? undefined : contractsFor(task, "single");
  return Bun.hash(
    JSON.stringify({
      task,
      contracts: rules,
      model: authorModel,
      authorBudget: handoff ? sessionBudget : authorBudget,
      limit: handoff ? sessionBudget.seconds * 1000 : limit,
      instructions: handoff
        ? instructions(true)
        : instructions(false) + "\n" + sessionOptions({}).instructions,
      handoff,
    }),
  ).toString(16);
}

export async function captureDraft(task: Case, base: Files) {
  const { name, repo, before, request, example } = task;
  const { files, ...capture } = await author(
    {
      base,
      files: base,
      request,
      example,
      tests: task.tests,
      references: await references(task),
      firstEdit: true,
    },
    startAttempt(sessionBudget.seconds * 1000).stopAt,
    0,
  );
  const changes = changedFiles({ from: base, to: files });
  return { name, repo, before, request, changes, capture, inputs: inputs(task, { changes, capture }) };
}

export function restore(base: Files, changes: Files) {
  for (const [path, text] of Object.entries(changes)) {
    if (!editable(base, path) || typeof text !== "string") throw new Error(`Invalid source edit: ${path}`);
  }
  return { ...base, ...changes };
}

export function validate(task: Case, pair: Pair) {
  if (pair.name !== task.name || pair.inputs !== inputs(task) || !pair.draft || !pair.alone || !pair.assisted)
    throw new Error(`Different inputs or missing result for ${task.name}`);
  return pair;
}

export function requestFor(task: Case, next?: NonNullable<Case["next"]>[number]) {
  return next ? `Keep this earlier behavior: ${task.request}\nNew request: ${next.request}` : task.request;
}

export function assignment(
  task: Case,
  session: Session | undefined,
  next?: NonNullable<Case["next"]>[number],
) {
  const input = { request: requestFor(task, next), session, example: task.example, tests: task.tests };
  if (session && !session.review) return input;
  return { ...input, contracts: contractsFor(task, session ? "session" : "single") };
}

export async function attempt(
  task: Case,
  draft: Files,
  options: {
    base?: Files;
    clock?: ReturnType<typeof startAttempt>;
    advice?: Awaited<ReturnType<typeof review>> | undefined;
    next?: NonNullable<Case["next"]>[number] | undefined;
    session?: Session;
    resume?: Capture | undefined;
  } = {},
) {
  const { advice, next, session, base = draft } = options;
  const clock = options.clock ?? startAttempt(session ? sessionBudget.seconds * 1000 : limit);
  const input = {
    ...assignment(task, session, next),
    references: await references(task),
    files: draft,
    base,
    review: advice?.feedback,
    resume: options.resume,
  };
  const { files, steps, openingWaitSeconds, done, stop, cost } = await author(
    input,
    clock.stopAt,
    advice?.cost ?? 0,
  );
  const submittedSeconds = (performance.now() - clock.started) / 1000;
  const checks = await verify(files, task, next);
  const result = {
    steps,
    ...(openingWaitSeconds !== undefined && { openingWaitSeconds }),
    done,
    ...(done && { submittedSeconds }),
    ...finishAttempt(stop, clock, checks.correct),
    checks,
    changes: changedFiles({ from: draft, to: files }),
    advice,
    cost: cost + (advice?.cost ?? 0),
  };
  return { files, result };
}

type Supplied = "partial" | "accepted" | "review" | Files;

async function suppliedDraft(task: Case, base: Files, source: Supplied, capture?: Capture) {
  if (source === "partial") return partial(task, base);
  if (typeof source === "string") {
    const { files, checks } = await upstream(task, base, source);
    if (source === "accepted" && !checks.correct)
      throw new Error(`${task.name} needs a complete, passing upstream patch.`);
    return { files, checks, changes: changedFiles({ from: base, to: files }) };
  }
  const files = restore(base, source);
  const changes = changedFiles({ from: base, to: files });
  if (!capture && !Object.keys(changes).length) throw new Error(`No changes for ${task.name}.`);
  const checks = await verify(files, task);
  return { files, checks, changes };
}

export async function makeDraft(task: Case, base: Files, source: "natural" | Supplied, capture?: Capture) {
  if (source === "natural") return attempt(task, base);
  const { files, checks, changes } = await suppliedDraft(task, base, source, capture);
  // A capture records work in progress, including authors who made no edit before the deadline.
  const work = capture ?? { steps: [], seconds: 0, cost: 0, done: true, stop: "finished" };
  const result: Outcome = {
    ...work,
    checks,
    changes,
    passed: work.done && checks.correct,
    advice: undefined,
  };
  return { files, result };
}

// The two authors see exactly the same patch. Neither sees how the first draft was graded.
export async function compare(
  task: Case,
  assistedFirst: boolean,
  saved?: Pair,
  supplied = false,
): Promise<Pair> {
  const { name, repo, before, request } = task;
  const base = await loadSource(task);
  const draft = saved
    ? { files: restore(base, validate(task, saved).draft.changes), result: saved.draft }
    : await makeDraft(task, base, supplied ? "partial" : "natural");
  return withDraft(
    { ...contractsFor(task, "single"), ...base, "REQUEST.md": request },
    draft.result.changes,
    async (snapshot) => {
      async function continueDraft(assisted: boolean) {
        const clock = startAttempt(limit);
        const advice =
          assisted && snapshot.changes.length
            ? await review(snapshot, MODELS, undefined, clock.stopAt)
            : undefined;
        const { result } = await attempt(task, draft.files, { base, clock, advice });
        return result;
      }
      const arms = saved
        ? { assisted: await continueDraft(true), alone: saved.alone }
        : assistedFirst
          ? { assisted: await continueDraft(true), alone: await continueDraft(false) }
          : { alone: await continueDraft(false), assisted: await continueDraft(true) };
      return {
        name,
        repo,
        before,
        request,
        inputs: inputs(task),
        assistedFirst: saved?.assistedFirst ?? assistedFirst,
        model: authorModel,
        partial: saved?.partial ?? supplied,
        draft: draft.result,
        ...arms,
      };
    },
  );
}

// Each follow-up starts from the same frozen handoff, including the reference implementation.
export async function follow(task: Case, pair: Pair) {
  if (!task.next?.length || !pair.alone) throw new Error(`Missing follow-ups or pair for ${task.name}`);
  const { name, repo } = task;
  const base = await loadSource(task);
  const draft = restore(base, validate(task, pair).draft.changes);
  const versions = {
    alone: restore(draft, pair.alone.changes),
    assisted: restore(draft, pair.assisted.changes),
    upstream: await loadSource(task, task.after),
  };
  const trials = [];
  for (const origin of ["alone", "assisted", "upstream"] as const) {
    const files = versions[origin];
    const submitted = origin === "upstream" || pair[origin].passed;
    const starting = await verify(files, task);
    for (const next of task.next) {
      const already = (await execute(files, next.check)).ok;
      const { result } = await attempt(task, files, { next });
      trials.push({
        origin,
        request: next.request,
        starting: submitted && starting.correct,
        already,
        ...result,
      });
    }
  }
  return { name, repo, trials };
}
