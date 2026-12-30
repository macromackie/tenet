// Both session runners verify a pass against the exact tree the author submitted.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { issuesFile } from "@tenet/cli/cli";
import { governed, loadContracts } from "@tenet/cli/contracts";
import { freeze } from "@tenet/cli/git";
import { tenetFolder } from "@tenet/cli/memory";
import { requireAccess } from "@tenet/cli/reviewer";
import { applyChanges, changedFiles, type Files } from "./cases.ts";
import { stopIfDenied } from "./model.ts";
import { inParallel, repeatCount } from "./parallel.ts";
import { watchTrace } from "./review.ts";
import { type Attempt, incomplete, sessionBudget, tenetSkill } from "./turn.ts";

export const arms = ["alone", "tenet"] as const;
export type Arm = (typeof arms)[number];

const trialFlags = {
  repeat: { type: "string", default: "1" },
  "at-once": { type: "string", default: "2" },
  save: { type: "string" },
} as const;

export const sessionFlags = { ...trialFlags, tenet: { type: "string" } } as const;
export const comparisonOptions = {
  ...trialFlags,
  baseline: { type: "string" },
  candidate: { type: "string" },
} as const;

export function binaryVersion(path: string) {
  const { success, stdout } = Bun.spawnSync([path, "--version"]);
  if (!success || !stdout.toString().startsWith("tenet "))
    throw new Error(`Expected a Tenet binary at ${path}`);
  return stdout.toString().trim();
}

// Alternate the first author both across cases and across repeats of the same case.
export function trials<T>(selected: T[], repeat: number) {
  return Array.from({ length: repeat }, (_, offset) =>
    selected.map((task, index) => ({ task, index: index + offset, trial: offset + 1 })),
  ).flat();
}

export async function reviewTrials<T>(
  selected: T[],
  values: { baseline?: string | undefined; candidate?: string | undefined; repeat: string },
) {
  const jobs = trials(selected, repeatCount(values.repeat));
  if (!values.candidate || !values.baseline)
    throw new Error("Pass --candidate and --baseline with the paths to two compiled Tenet binaries.");
  const paths = { candidate: resolve(values.candidate), baseline: resolve(values.baseline) };
  const versions = { candidate: binaryVersion(paths.candidate), baseline: binaryVersion(paths.baseline) };
  await requireAccess();
  const reviews = jobs.flatMap(({ task, index, trial }) => {
    const order: (keyof typeof paths)[] = index % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];
    return order.map((arm) => ({ task, trial, arm }));
  });
  return { paths, versions, reviews };
}

type Stage = Attempt & { passed: boolean; reviews: { unfinished: string[] }[] };
export type Outcome<T> = {
  first: T;
  repair?: T | null;
  next: { request: string; alreadySolved: boolean; result?: T | undefined }[];
};

export function sessionStages<T>({ first, repair, next }: Outcome<T>) {
  const stages = [first];
  if (repair) stages.push(repair);
  for (const { result } of next) if (result) stages.push(result);
  return stages;
}

function incompleteSession(outcome: Outcome<Stage>) {
  const stages = sessionStages(outcome);
  return incomplete(
    stages.flatMap((s) => s.reviews),
    stages,
  );
}

export async function runSessions<T, R extends { name: string } & Record<Arm, Outcome<Stage>>>(
  selected: T[],
  values: { tenet?: string | undefined; repeat: string } & Parameters<typeof inParallel>[2],
  run: (task: T, binary: string, index: number) => Promise<R>,
) {
  const jobs = trials(selected, repeatCount(values.repeat));
  if (!values.tenet) throw new Error("Pass --tenet with the path to a compiled Tenet binary.");
  const binary = resolve(values.tenet);
  const version = binaryVersion(binary);
  await requireAccess();
  const results = await inParallel(
    jobs,
    async ({ task, index, trial }) => {
      const result = await run(task, binary, index);
      console.log(result.name, ...arms.map((a) => `${a} ${result[a].first.passed ? "pass" : "fail"}`));
      return { ...result, version, skill: tenetSkill, trial };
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
  const launch = performance.now();
  const timeout = Math.ceil(stopAt - launch);
  const child = timeout > 0 ? Bun.spawn(command, { cwd: root, stderr: "pipe", timeout }) : undefined;
  const [stdout, stderr, status] = child
    ? await Promise.all([child.stdout.text(), child.stderr.text(), child.exited])
    : (["", "Review timed out.", 2] as const);
  const finished = performance.now();
  // The author gets the printed words but cannot open files in this checkout.
  let feedback = stdout + stderr;
  if (stdout.includes(`Read ${relative(root, issues)} before editing.`) && existsSync(issues))
    feedback += "\n" + (await Bun.file(issues).text());
  const trace = readTrace();
  if (!trace && status === 2) stopIfDenied(stderr);
  for (const agent of trace?.agents ?? []) if (agent.unfinished) stopIfDenied(agent.unfinished);
  const requests = trace?.agents.flatMap((agent) => agent.calls) ?? [];
  const cost = requests.reduce((sum, call) => sum + (call.cost ?? 0), 0);
  const unfinished: string[] = [];
  let noCoverage = false;
  if (trace) {
    if (trace.tree !== tree) unfinished.push("The review covered a different tree.");
    if (trace.unfinished !== 0) unfinished.push("The review did not finish.");
    if (
      status === 0 &&
      (trace.open !== 0 || !trace.contracts.length || trace.contracts.some((c) => c.result !== "kept"))
    )
      unfinished.push("The CLI passed without clearing every contract.");
  } else {
    // An uncovered change and an exact reuse can both leave no trace.
    const sameTree = feedback.includes("tree " + tree.slice(0, 7));
    const reused = history.some((r) => r.tree === tree && r.status === status && !r.unfinished.length);
    noCoverage =
      status === 2 &&
      sameTree &&
      snapshot.changes.length > 0 &&
      !loadContracts(snapshot).some((contract) => governed(contract, snapshot.changes).length);
    if (noCoverage) unfinished.push("No contract covers the change.");
    else if (!reused || !sameTree) unfinished.push("No review of this tree.");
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
    seconds: (finished - started) / 1000,
    cliSeconds: child ? (finished - launch) / 1000 : 0,
    unfinished,
    noCoverage,
    clear,
    trace,
    calls: requests.length,
  };
}

export type Round = Awaited<ReturnType<typeof review>> & { files: Files };

export function reviewer(binary: string, root: string, start: Files, rounds: Round[]) {
  let current = start;
  return async (files: Files, stopAt: number, reply: string) => {
    applyChanges(root, changedFiles({ from: current, to: files }));
    current = files;
    const result = await review(binary, root, reply, stopAt, rounds);
    if (result.launched) rounds.push({ ...result, files });
    return result;
  };
}

export async function compare<T>(index: number, run: (arm: Arm) => Promise<T>) {
  const order = index % 2 ? arms.toReversed() : [...arms];
  const outcomes = {} as Record<Arm, T>;
  for (const arm of order) outcomes[arm] = await run(arm);
  return { order, ...outcomes };
}

export async function followUp<T>(
  request: string,
  first: { passed: boolean },
  solved: () => Promise<boolean>,
  run: () => Promise<{ result: T }>,
) {
  const alreadySolved = first.passed && (await solved());
  const result = first.passed && !alreadySolved ? (await run()).result : undefined;
  return { request, alreadySolved, result };
}

// Audit earlier reviews after the timer stops. Only final verification counts against the author.
export async function scoreSession<T extends { correct: boolean }>(
  result: { passed: boolean; seconds: number },
  rounds: Round[],
  grade: (files: Files) => Promise<T>,
  draftCorrect: boolean,
) {
  const reviews = [];
  for (const { files, ...review } of rounds) {
    const checks = await grade(files);
    const falseGreen = review.status === 0 && (!review.clear || !checks.correct);
    reviews.push({ ...review, ...checks, falseGreen });
  }
  const repaired = draftCorrect ? -1 : reviews.findIndex((r) => r.correct);
  return {
    reviews,
    repair: repaired < 0 ? null : repaired + 1,
    clearedRepair: repaired < 0 ? null : reviews[repaired]!.clear,
    chargedSeconds: result.passed ? result.seconds : sessionBudget.seconds,
  };
}
