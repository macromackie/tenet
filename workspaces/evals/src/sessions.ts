// Both session runners verify a pass against the exact tree the author submitted.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { issuesFile } from "@tenet/cli/cli";
import { freeze } from "@tenet/cli/git";
import { tenetFolder } from "@tenet/cli/memory";
import { requireAccess } from "@tenet/cli/reviewer";
import { applyChanges, changedFiles, type Files } from "./cases.ts";
import { inParallel, repeatCount } from "./parallel.ts";
import { watchTrace } from "./review.ts";
import { type Attempt, incomplete, type Session, sessionBudget } from "./turn.ts";

export type Binaries = { baseline: string; candidate: string };
export const arms = ["alone", "baseline", "candidate"] as const;
export type Arm = (typeof arms)[number];

function orderFor(index: number) {
  const order: Arm[] = index % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];
  order.splice(index % 3, 0, "alone");
  return order;
}

export const comparisonOptions = {
  baseline: { type: "string" },
  candidate: { type: "string" },
  repeat: { type: "string", default: "1" },
  "at-once": { type: "string", default: "2" },
  save: { type: "string" },
} as const;

type Options = { baseline?: string | undefined; candidate?: string | undefined; repeat: string };

async function schedule<T>(selected: T[], values: Options) {
  const repeat = repeatCount(values.repeat);
  if (!values.candidate || !values.baseline)
    throw new Error("Pass --candidate and --baseline with the paths to two compiled Tenet binaries.");
  const paths = { candidate: resolve(values.candidate), baseline: resolve(values.baseline) };
  function version(path: string) {
    const { success, stdout } = Bun.spawnSync([path, "--version"]);
    if (!success || !stdout.toString().startsWith("tenet "))
      throw new Error(`Expected a Tenet binary at ${path}`);
    return stdout.toString().trim();
  }
  const versions = { candidate: version(paths.candidate), baseline: version(paths.baseline) };
  await requireAccess();
  return { paths, versions, jobs: trials(selected, repeat) };
}

// Alternate the first author both across cases and across repeats of the same case.
export function trials<T>(selected: T[], repeat: number) {
  return Array.from({ length: repeat }, (_, offset) =>
    selected.map((task, index) => ({ task, index: index + offset, trial: offset + 1 })),
  ).flat();
}

export async function reviewTrials<T>(selected: T[], values: Options) {
  const { paths, versions, jobs } = await schedule(selected, values);
  const reviews = jobs.flatMap(({ task, index, trial }) =>
    orderFor(index)
      .filter((arm) => arm !== "alone")
      .map((arm) => ({ task, trial, arm })),
  );
  return { paths, versions, reviews };
}

type Outcome = {
  first: Attempt & { passed: boolean; reviews: { unfinished: string[] }[] };
  next: Attempt | undefined | { result: Attempt | undefined }[];
};

function incompleteSession({ first, next }: Outcome) {
  const followUps = Array.isArray(next) ? next.map((n) => n.result) : [next];
  return incomplete(first.reviews, [first, ...followUps]);
}

export async function runSessions<T, R extends { name: string } & Record<Arm, Outcome>>(
  selected: T[],
  values: Options & Parameters<typeof inParallel>[2],
  run: (task: T, paths: Binaries, index: number) => Promise<R>,
) {
  const { paths, versions, jobs } = await schedule(selected, values);
  const results = await inParallel(
    jobs,
    async ({ task, index, trial }) => {
      const result = await run(task, paths, index);
      console.log(result.name, ...arms.map((a) => `${a} ${result[a].first.passed ? "pass" : "fail"}`));
      return { ...result, versions, trial };
    },
    values,
  );
  if (results.some((result) => arms.some((arm) => incompleteSession(result[arm])))) process.exitCode = 2;
  return results;
}

export async function review(
  binary: string,
  root: string,
  reply: string,
  stopAt: number,
  history: { tree: string; status: number; unfinished: string[] }[],
) {
  const started = performance.now();
  using snapshot = freeze(root);
  const { tree } = snapshot;
  const home = tenetFolder(root);
  const issues = issuesFile(home);
  const readTrace = watchTrace(home);
  const command = [binary];
  if (reply) command.push("reply", "--", reply);
  const timeout = Math.ceil(stopAt - performance.now());
  const child = timeout > 0 ? Bun.spawn(command, { cwd: root, stderr: "pipe", timeout }) : undefined;
  const [stdout, stderr, status] = child
    ? await Promise.all([child.stdout.text(), child.stderr.text(), child.exited])
    : (["", "Review timed out.", 2] as const);
  const seconds = (performance.now() - started) / 1000;
  // The author gets the printed words but cannot open files in this checkout.
  let feedback = stdout + stderr;
  if (stdout.includes(`Read ${relative(root, issues)} before editing.`) && existsSync(issues))
    feedback += "\n" + (await Bun.file(issues).text());
  const trace = readTrace();
  const requests = trace?.agents.flatMap((agent) => agent.calls) ?? [];
  const cost = requests.reduce((sum, call) => sum + (call.cost ?? 0), 0);
  const retries = requests.filter((call) => call.again).length;
  const unfinished: string[] = [];
  if (trace) {
    if (trace.tree !== tree) unfinished.push("The review covered a different tree.");
    if (trace.unfinished !== 0) unfinished.push("The review did not finish.");
    if (
      status === 0 &&
      (trace.open !== 0 || !trace.contracts.length || trace.contracts.some((c) => c.result !== "kept"))
    )
      unfinished.push("The CLI passed without clearing every contract.");
  } else {
    // An exact reuse with no model calls writes no trace.
    const reused = history.some((r) => r.tree === tree && r.status === status && !r.unfinished.length);
    if (!reused || !feedback.includes("tree " + tree.slice(0, 7))) unfinished.push("No review of this tree.");
  }
  if (status !== 0 && status !== 1) unfinished.push("No verdict.");
  const clear = status === 0 && !unfinished.length;
  return {
    launched: !!child,
    tree,
    reply,
    feedback,
    status,
    cost,
    seconds,
    unfinished,
    clear,
    trace,
    calls: requests.length,
    retries,
  };
}

export type Round = Awaited<ReturnType<typeof review>> & { files: Files };

export function reviewer(
  binary: string,
  root: string,
  start: Files,
  rounds: Round[],
): NonNullable<Session["review"]> {
  let current = start;
  return async (files, stopAt, reply) => {
    applyChanges(root, changedFiles({ from: current, to: files }));
    current = files;
    const result = await review(binary, root, reply, stopAt, rounds);
    if (result.launched) rounds.push({ ...result, files });
    return result;
  };
}

export async function compare<T>(index: number, run: (arm: Arm) => Promise<T>) {
  const order = orderFor(index);
  const outcomes = {} as Record<Arm, T>;
  for (const arm of order) outcomes[arm] = await run(arm);
  return { order, ...outcomes };
}

// One request in one trial. A fresh author should never break a tie between identical submissions.
export function followUp<T extends { cost: number }>(
  solved: (files: Files) => Promise<boolean>,
  attempt: (files: Files) => Promise<{ result: T }>,
) {
  const seen: { arm: Arm; files: Files; result: T | undefined }[] = [];
  return async (arm: Arm, first: { passed: boolean }, files: Files) => {
    if (!first.passed) return;
    const prior = seen.find((entry) => isDeepStrictEqual(entry.files, files));
    if (prior) {
      const result = prior.result && { ...prior.result, cost: 0, reusedFrom: prior.arm };
      return { alreadySolved: !result, result };
    }
    const alreadySolved = await solved(files);
    const result = alreadySolved ? undefined : (await attempt(files)).result;
    seen.push({ arm, files, result });
    return { alreadySolved, result };
  };
}

// Audit earlier reviews after the timer stops. Only final verification counts against the author.
export async function scoreSession<T extends { correct: boolean }>(
  result: { passed: boolean; seconds: number },
  rounds: Round[],
  grade: (files: Files) => Promise<T>,
  draftCorrect?: boolean,
) {
  const reviews = [];
  for (const { files, ...review } of rounds) {
    const checks = await grade(files);
    const falseGreen = review.status === 0 && (!review.clear || !checks.correct);
    reviews.push({ ...review, ...checks, falseGreen });
  }
  // An empty package draft skips review. The first reviewed tree can already be a repair.
  const startedCorrect = draftCorrect ?? reviews[0]?.correct;
  const repaired = startedCorrect ? -1 : reviews.findIndex((r) => r.correct);
  return {
    reviews,
    repair: repaired < 0 ? null : repaired + 1,
    clearedRepair: repaired < 0 ? null : reviews[repaired]!.clear,
    chargedSeconds: result.passed ? result.seconds : sessionBudget.seconds,
  };
}
