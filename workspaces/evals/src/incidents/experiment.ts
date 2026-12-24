import { MODELS } from "@tenet/cli/reviewer";
import { changedFiles, type Files, starterFiles, withDraft } from "../cases.ts";
import { review } from "../review.ts";
import { author, authorBudget, authorModel, editable, instructions } from "./author.ts";
import { type Case, partial, verify } from "./cases.ts";
import { execute, loadSource } from "./environment.ts";

const contracts = starterFiles();
contracts[".contracts/callers.md"] = `---
applies: "**/*.py"
---
# Keep the behavior callers rely on

Meet the request in REQUEST.md for every affected caller. Keep the existing public behavior
outside that request, including error handling and repeated use.

## Why

A fix in one entry point can leave another caller with the old behavior.

## Bad

An option works on the first invocation but disappears when the same object is used again.

## Good

Both calls honor the option. Callers who omit it still get the previous default.
`;

const limit = 150_000;

function startAttempt() {
  const started = performance.now();
  return { started, stopAt: started + limit };
}

type Outcome = Awaited<ReturnType<typeof attempt>>["result"];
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

// Reusing an unaided result requires the same starting code, task, checks and author settings.
export function inputs(task: Case) {
  return Bun.hash(
    JSON.stringify({ task, contracts, model: authorModel, authorBudget, limit, instructions }),
  ).toString(16);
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

async function attempt(
  task: Case,
  base: Files,
  changes: Files,
  { started, stopAt } = startAttempt(),
  advice?: Awaited<ReturnType<typeof review>>,
  next?: NonNullable<Case["next"]>[number],
) {
  const request = next
    ? `Keep this earlier behavior: ${task.request}\nNew request: ${next.request}`
    : task.request;
  const input = { request, example: task.example, contracts, files: base, changes, review: advice?.feedback };
  const { files, ...work } = await author(input, stopAt, advice?.cost ?? 0);
  const checks = await verify(files, task, next);
  const finished = performance.now();
  const result = {
    ...work,
    checks,
    changes: changedFiles({ from: base, to: files }),
    advice,
    passed: work.done && checks.correct && finished <= stopAt,
    stop: finished > stopAt ? "time" : work.stop,
    cost: work.cost + (advice?.cost ?? 0),
    seconds: (finished - started) / 1000,
  };
  return { files, result };
}

// Deliberately incomplete controls have no first-author time or cost.
async function suppliedDraft(task: Case, base: Files) {
  const { files, checks, changes } = await partial(task, base);
  const result: Outcome = {
    checks,
    changes,
    steps: [],
    seconds: 0,
    cost: 0,
    done: true,
    stop: "finished",
    passed: false,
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
  const base = await loadSource(repo, task.source, before);
  const draft = saved
    ? { files: restore(base, validate(task, saved).draft.changes), result: saved.draft }
    : supplied
      ? await suppliedDraft(task, base)
      : await attempt(task, base, {});
  return withDraft(
    { ...contracts, ...base, "REQUEST.md": request },
    draft.result.changes,
    async (snapshot) => {
      const diff = Object.fromEntries(snapshot.diffs(5));
      async function continueDraft(assisted: boolean) {
        const clock = startAttempt();
        const advice =
          assisted && snapshot.changes.length
            ? await review(snapshot, MODELS, undefined, clock.stopAt)
            : undefined;
        const { result } = await attempt(task, draft.files, diff, clock, advice);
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
  const { repo, source, name } = task;
  const base = await loadSource(repo, source, task.before);
  const draft = restore(base, validate(task, pair).draft.changes);
  const versions = {
    alone: restore(draft, pair.alone.changes),
    assisted: restore(draft, pair.assisted.changes),
    upstream: await loadSource(repo, source, task.after),
  };
  const trials = [];
  for (const origin of ["alone", "assisted", "upstream"] as const) {
    const files = versions[origin];
    const submitted = origin === "upstream" || pair[origin].passed;
    const starting = await verify(files, task);
    for (const next of task.next) {
      const already = (await execute(files, next.check)).ok;
      const { result } = await attempt(task, files, {}, startAttempt(), undefined, next);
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
