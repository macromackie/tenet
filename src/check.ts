// One whole check: plan the questions, ask them all at once, and stop in time.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type Contract, governed } from "./contracts.ts";
import { arrange, type Clash, compare, hear, type Heard, type Item, items } from "./coordinator.ts";
import { type Change, currentBranch, type Snapshot } from "./git.ts";
import { type Measure, measureBeside } from "./measure.ts";
import { CHECK, digest, parts, REVIEW } from "./question.ts";
import type { Finding, Memory } from "./memory.ts";
import { contains, reviewContract, type Task } from "./review.ts";
import {
  ANSWERS,
  type ModelChoice,
  MODELS,
  openReviewers,
  type Provider,
  type Unfinished,
} from "./reviewer.ts";
import { openHandoff } from "./subagent.ts";
import { Trace } from "./trace.ts";

export type Run = { snapshot: Snapshot; contracts: Contract[]; memory: Memory; folder: string };
export type Done = { contract: Contract; broken: boolean; reused: boolean };
export type Report = {
  governing: Contract[];
  open: Item[];
  accepted: Finding[];
  /** Findings that closed in this run. A note says why when it was not simply fixed. */
  closed: Finding[];
  /** Contracts without a verdict, and anything else that got no answer. */
  unfinished: { name: string; why: string }[];
  /** What came of the reply, when there was one. */
  heard: Heard | undefined;
  clashes: Clash[];
  numbers: Measure;
  cost: number;
  /** The file of questions for a subagent, when there is no model key. */
  questions: string | undefined;
};

type Options = {
  /** When to stop, in milliseconds since this process started. */
  stopAt: number;
  /** What the author of the change says about the open findings. */
  reply?: string | undefined;
  onDone?: (done: Done) => void;
  models?: ModelChoice;
  provider?: Provider | undefined;
};

export async function checkChange(run: Run, changes: Change[], options: Options): Promise<Report> {
  const { snapshot, contracts, memory, folder } = run;
  const { stopAt, reply, onDone, models = MODELS, provider } = options;
  const before = memory.findings.filter(({ state }) => state === "open");
  followChange(run);
  const measured = measureBeside({ ...snapshot.frozen, changes });
  const tasks = plan(run, changes, models);
  const governing = [...new Set(tasks.map(({ contract }) => contract))];

  // A run that was cut short left its reviewers in a folder named after the code they were reading. Any other folder is stale.
  const runs = join(folder, "runs");
  const own = join(runs, snapshot.tree);
  mkdirSync(own, { recursive: true });
  for (const old of readdirSync(runs))
    if (old !== snapshot.tree) rmSync(join(runs, old), { recursive: true });
  const handoff = process.env.OPENROUTER_API_KEY ? undefined : openHandoff(folder, snapshot.tree);
  const trace = new Trace(folder, {
    branch: currentBranch(snapshot.root),
    tree: snapshot.tree,
    files: changes.length,
    contracts: governing.map(({ id }) => ({ id })),
  });
  const reviewers =
    handoff ?? (await openReviewers(join(own, "reviewers.sqlite"), snapshot, { models, provider, trace }));
  const desk = { snapshot, contracts, memory, reviewers };

  const { missing, need } = openQuestions();
  const reused = new Set<string>();

  const openIn = (some: Contract[]) =>
    memory.findings.filter((f) => f.state === "open" && some.some(({ id }) => id === f.contract));
  // Contracts are compared only when the change touches them, so that nobody waits for it on any other run.
  const rulesChanged = contracts.some((contract) =>
    snapshot.changes.some(({ path }) => path === contract.path),
  );
  const answers: { heard?: Heard | undefined; clashes?: Clash[] | undefined; open?: Item[] | undefined } = {};
  const work = async () => {
    const hearing = reply && need("your reply", hear(reply, desk)).then((heard) => (answers.heard = heard));
    const comparing =
      rulesChanged &&
      need("how the contracts fit together", compare(desk)).then((clashes) => (answers.clashes = clashes));
    const reviewing = governing.map(async (contract) => {
      const mine = tasks.filter((task) => task.contract === contract);
      const done = await need(contract.id, reviewContract(mine, { ...desk, measure: () => measured }));
      // A reason that is still being judged can settle what this contract found.
      if (openIn([contract]).length > 0) await hearing;
      if (done?.reused) reused.add(contract.id);
      if (done) onDone?.({ contract, broken: openIn([contract]).length > 0, ...done });
    });
    await Promise.all([hearing, comparing, ...reviewing]);
    answers.open = await need("putting the findings together", arrange(openIn(governing), desk));
  };
  await inTime(stopAt, work());
  const cost = await reviewers.cost();
  await reviewers.close();
  memory.save();

  const { heard, clashes = [], open = items(openIn(governing), memory.arranged) } = answers;
  for (const { finding, verdict } of heard?.judged ?? [])
    if ("unfinished" in verdict) missing.set(`your reason for ${finding.number}`, verdict.unfinished);
  const unfinished = [...missing].map(([name, why]) => ({ name, why }));
  const broken = new Set(openIn(governing).map(({ contract }) => contract));
  trace.end({
    contracts: governing.map(({ id }) => ({
      id,
      result: missing.has(id) ? "not finished" : broken.has(id) ? "broken" : "kept",
      reused: reused.has(id),
    })),
    open: open.length,
    unfinished: unfinished.length,
  });
  if (unfinished.length === 0) rmSync(own, { recursive: true });
  // An accepted reason is told for as long as its file is in the change, because whoever merges has to know of it.
  const accepted = memory.findings.filter(
    ({ state, contract, path }) =>
      state === "accepted" &&
      governing.some(({ id }) => id === contract) &&
      snapshot.changes.some((change) => change.path === path),
  );
  const questions = handoff?.write();
  const closed = before.filter(({ state }) => state === "fixed");
  const numbers = await measured;
  return { governing, open, accepted, closed, unfinished, heard, clashes, numbers, cost, questions };
}

/** Keeps a list of what a run asked and has no answer to, and why. */
export function openQuestions() {
  const missing = new Map<string, string>();
  async function need<T extends object>(
    name: string,
    answer: Promise<T | Unfinished>,
  ): Promise<T | undefined> {
    missing.set(name, "It ran out of time.");
    const result = await answer;
    if ("unfinished" in result) {
      missing.set(name, result.unfinished);
      return undefined;
    }
    missing.delete(name);
    return result;
  }
  return { missing, need };
}

/** Waits for the work, but only until `stopAt`. */
export async function inTime(stopAt: number, work: Promise<unknown>) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, stopAt - performance.now());
  await Promise.race([work, promise]).finally(() => clearTimeout(timer));
}

/** Changed lines one reviewer goes through. With more, it stops after the first few problems. With fewer, a run costs more. */
const SHARE = 300;

/**
 * Splits a change between reviewers: each gets one contract, and as many of the files it governs as one reviewer can go through.
 * All of them see the whole change, because a rule about grants can be broken by how a query elsewhere uses them.
 */
export function plan(
  { snapshot, contracts, memory }: Pick<Run, "snapshot" | "contracts"> & { memory: Pick<Memory, "findings"> },
  changes: Change[],
  models: object,
): Task[] {
  const all = parts(snapshot, changes);
  return contracts.flatMap((contract) => {
    const about = new Set(governed(contract, changes).map(({ path }) => path));
    if (about.size === 0) return [];
    for (const { state, contract: id, path } of memory.findings)
      if (state === "open" && id === contract.id) about.add(path);
    return all.flatMap(({ files, sections }) =>
      shares(files.filter(({ path }) => about.has(path))).map((share) => ({
        contract,
        files: share,
        sections,
        key: digest(models, REVIEW, CHECK, ANSWERS.review, contract.text, sections, share),
      })),
    );
  });
}

function shares(files: Change[]): Change[][] {
  const result: Change[][] = [];
  let size = Number.POSITIVE_INFINITY;
  for (const file of files) {
    const own = file.added + file.removed;
    if (size + own > SHARE) {
      result.push([]);
      size = 0;
    }
    size += own;
    result.at(-1)?.push(file);
  }
  return result;
}

/**
 * Moves findings along with their code, and closes those that no question can settle any more, because their file or their
 * contract left the change.
 */
function followChange({ memory, contracts, snapshot }: Run) {
  const { changes } = snapshot;
  for (const finding of memory.findings) {
    // Git knows no old path for a file that is new in the change, so there the quote has to tell.
    const change =
      changes.find(({ path }) => path === finding.path) ??
      changes.find(({ from }) => from === finding.path) ??
      changes.find(({ path }) => contains(snapshot.changedLines(path) ?? "", finding.quote));
    if (change) finding.path = change.path;
    if (finding.state !== "open") continue;
    const contract = contracts.find(({ id }) => id === finding.contract);
    if (contract && change && governed(contract, changes).length > 0) continue;
    finding.state = "fixed";
    if (!contract) finding.note = "its contract was removed";
    else if (!change) finding.note = "its file is no longer in the change";
    else finding.note = "its contract no longer applies";
  }
}
