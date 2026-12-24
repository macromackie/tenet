// Run a review plan to a deadline and collect the verdict.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ReviewPlan } from "./plan.ts";
import {
  arrange,
  type Clash,
  compare,
  hear,
  type Heard,
  type Item,
  items,
  numberIssues,
  issueOf,
} from "./coordinator.ts";
import { currentBranch } from "./git.ts";
import { measureBeside } from "./measure.ts";
import { followChange } from "./findings.ts";
import type { Finding, Memory } from "./memory.ts";
import { reviewContract } from "./review.ts";
import { openReviewers, type Provider, type Unfinished } from "./reviewer.ts";
import { openHandoff } from "./subagent.ts";
import { type Contracts, Trace } from "./trace.ts";

export type Run = { plan: ReviewPlan; memory: Memory; folder: string };
export type Report = {
  plan: ReviewPlan;
  results: Contracts;
  status: 0 | 1 | 2;
  handoff: boolean;
  open: Item[];
  accepted: Finding[];
  /** Findings that closed in this run. A note says why when it was not simply fixed. */
  closed: Finding[];
  moved: Finding[];
  /** Contracts without a verdict, and anything else that got no answer. */
  unfinished: { name: string; why: string }[];
  /** What came of the reply, when there was one. */
  heard: Heard | undefined;
  clashes: Clash[];
  cost: number;
  /** The file of questions for a subagent, when there is no model key. */
  questions: string | undefined;
};

type Options = {
  /** When to stop, in milliseconds since this process started. */
  stopAt: number;
  /** What the author of the change says about the open findings. */
  reply?: string | undefined;
  provider?: Provider | undefined;
};

export async function checkChange(run: Run, options: Options): Promise<Report> {
  const { plan, memory, folder } = run;
  const { snapshot, contracts, changes, reviews } = plan;
  const { stopAt, reply, provider } = options;
  const before = memory.findings.filter((f) => f.state === "open" && plan.selected(f.path));
  followChange(memory.findings, plan);
  const measured = measureBeside({ ...snapshot.frozen, changes });
  const governing = [...reviews.keys()];

  // A run that was cut short left its reviewers in a folder named after the code they were reading. Any other folder is stale.
  const runs = join(folder, "runs");
  const own = join(runs, plan.context);
  mkdirSync(own, { recursive: true });
  for (const old of readdirSync(runs)) if (old !== plan.context) rmSync(join(runs, old), { recursive: true });
  const handoff = process.env.OPENROUTER_API_KEY ? undefined : openHandoff(folder, plan.context);
  const trace = new Trace(folder, {
    branch: currentBranch(snapshot.root),
    tree: snapshot.tree,
    files: changes.length,
    contracts: governing.map(({ id }) => ({ id })),
  });
  const reviewers =
    handoff ??
    (await openReviewers(join(own, "reviewers.sqlite"), snapshot, { models: plan.models, provider, trace }));
  const desk = { snapshot, contracts, memory, reviewers };

  const { missing, need } = openQuestions();
  const reused = new Set<string>();

  const openIn = () => memory.findings.filter((f) => f.state === "open" && plan.changed.has(f.path));
  const answers: { heard?: Heard | undefined; clashes?: Clash[] | undefined; open?: Item[] | undefined } = {};
  const work = async () => {
    const hearing =
      reply && need("your reply", hear(reply, openIn(), desk)).then((heard) => (answers.heard = heard));
    const comparing =
      plan.rulesChanged &&
      need("how the contracts fit together", compare(desk)).then((clashes) => (answers.clashes = clashes));
    const reviewing = Array.from(reviews, async ([contract, tasks]) => {
      const done = await need(contract.id, reviewContract(tasks, { ...desk, measure: () => measured }));
      if (done?.reused) reused.add(contract.id);
    });
    await Promise.all([hearing, comparing, ...reviewing]);
    answers.open = await need("putting the findings together", arrange(openIn(), desk));
  };
  await inTime(stopAt, work());
  const cost = await reviewers.cost();
  await reviewers.close();

  const { heard, clashes = [], open = items(openIn(), memory.arranged) } = answers;
  numberIssues(open, memory.findings);
  memory.save();
  for (const { finding, verdict } of heard?.judged ?? [])
    if ("unfinished" in verdict) missing.set(`your reason for ${issueOf(finding)}`, verdict.unfinished);
  const unfinished = [...missing].map(([name, why]) => ({ name, why }));
  const broken = new Set(openIn().map(({ contract }) => contract));
  const results: Report["results"] = governing.map(({ id }) => ({
    id,
    result: missing.has(id) ? "not finished" : broken.has(id) ? "broken" : "kept",
    reused: reused.has(id),
  }));
  const { copies, surprising, leftovers, ...measurements } = await measured;
  trace.end({
    contracts: results,
    open: open.length,
    unfinished: unfinished.length,
    measurements,
  });
  if (unfinished.length === 0) rmSync(own, { recursive: true });
  // An accepted reason is told for as long as its file is in the change, because whoever merges has to know of it.
  const accepted = memory.findings.filter((f) => f.state === "accepted" && plan.changed.has(f.path));
  const questions = handoff?.write();
  const closed = before.filter(({ state }) => state === "fixed");
  const status = open.length || questions ? 1 : unfinished.length || !reviews.size ? 2 : 0;
  return {
    plan,
    results,
    status,
    handoff: !!handoff,
    open,
    accepted,
    closed,
    moved: before.filter((f) => f.state === "open" && !plan.selected(f.path)),
    unfinished,
    heard,
    clashes,
    cost,
    questions,
  };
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
