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
  pendingIssues,
  numberIssues,
} from "./coordinator.ts";
import { currentBranch } from "./git.ts";
import { measureBeside } from "./measure.ts";
import { followChange, issueOf } from "./findings.ts";
import type { Finding, Memory } from "./memory.ts";
import { reviewContract } from "./review.ts";
import { openReviewers, type Provider, type Unfinished } from "./reviewer.ts";
import { type Contracts, Trace } from "./trace.ts";

export type Run = { plan: ReviewPlan; memory: Memory; folder: string };
export type Report = {
  plan: ReviewPlan;
  results: Contracts;
  status: 0 | 1 | 2;
  open: Item[];
  accepted: Finding[];
  /** Findings that closed in this run. A note says why when it was not simply fixed. */
  closed: Finding[];
  /** An issue is fixed only when all its findings are fixed, including those outside a focused review. */
  fixed: number[];
  moved: Finding[];
  /** Contracts without a verdict, and anything else that got no answer. */
  unfinished: { name: string; why: string; wholeChange?: true }[];
  /** What came of the reply, when there was one. */
  heard: Heard | undefined;
  clashes: Clash[];
  cost: number;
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
  const before = memory.findings.filter(
    (f) => (f.state === "open" || f.state === "accepted") && plan.selected(f.path),
  );
  const original = reply ? structuredClone(before.filter((f) => f.state === "open")) : [];
  const ambiguous = followChange(memory.findings, plan);
  const moves: Report["unfinished"] = ambiguous.map(({ finding, outside }) => ({
    name: `possible move of issue ${issueOf(finding)}`,
    why: outside
      ? `A possible move from ${finding.path} falls outside this review. Check the whole change.`
      : `The line from ${finding.path} may have moved. Restore ${finding.contract} coverage to check it.`,
    ...(outside ? { wholeChange: true as const } : {}),
  }));
  const changesToIssues = () => ({
    closed: before.filter((f) => f.state === "fixed"),
    moved: before.filter((f) => f.state === "open" && !plan.selected(f.path)),
  });
  // Reverting the last edit can close issues without leaving anything to review.
  if (!changes.length) {
    if (before.length) memory.save();
    return {
      plan,
      status: 2,
      ...changesToIssues(),
      open: [],
      fixed: [],
      accepted: [],
      results: [],
      unfinished: moves,
      heard: undefined,
      clashes: [],
      cost: 0,
    };
  }
  const measured = measureBeside({ ...snapshot.frozen, changes });
  const governing = [...reviews.keys()];

  // A run that was cut short left its reviewers in a folder named after the code they were reading. Any other folder is stale.
  const runs = join(folder, "runs");
  const own = join(runs, plan.context);
  mkdirSync(own, { recursive: true });
  for (const old of readdirSync(runs)) if (old !== plan.context) rmSync(join(runs, old), { recursive: true });
  const trace = new Trace(folder, {
    branch: currentBranch(snapshot.root),
    tree: snapshot.tree,
    files: changes.length,
    contracts: governing.map(({ id }) => ({ id })),
  });
  const reviewers = await openReviewers(join(own, "reviewers.sqlite"), snapshot, {
    models: plan.models,
    provider,
    trace,
  });
  const desk = { snapshot, contracts, memory, reviewers, changes: memory.since(snapshot, plan.paths) };

  // A contract can have the same name as a coordinator task.
  const { missing, need } = openQuestions();
  const coordinator = openQuestions();
  const reused = new Set<string>();

  const openIn = () => memory.findings.filter((f) => f.state === "open" && plan.changed.has(f.path));
  const answers: { heard?: Heard | undefined; clashes?: Clash[] | undefined; open?: Item[] | undefined } = {};
  const review = async () => {
    await Promise.all(
      Array.from(reviews, async ([contract, tasks]) => {
        const done = await need(contract.id, reviewContract(tasks, { ...desk, measure: () => measured }));
        if (done?.reused) reused.add(contract.id);
      }),
    );
    return openIn().filter((f) => plan.includes(f) && !missing.has(f.contract));
  };
  const work = async () => {
    const reviewed = review();
    const hearing =
      reply &&
      coordinator
        .need("your reply", hear(reply, original, reviewed, desk))
        .then((heard) => (answers.heard = heard));
    const comparing =
      plan.rulesChanged &&
      coordinator
        .need("how the contracts fit together", compare(desk))
        .then((clashes) => (answers.clashes = clashes));
    await Promise.all([hearing, comparing, reviewed]);
    const undecided = answers.heard?.judged.some(({ verdict }) => "unfinished" in verdict);
    if (reply && (missing.size || coordinator.missing.size || undecided)) return;
    answers.open = await coordinator.need("putting the findings together", arrange(openIn(), desk));
  };
  await inTime(stopAt, work());
  const cost = await reviewers.cost();
  await reviewers.close();

  const { heard, clashes = [], open = pendingIssues(openIn(), !!reply) } = answers;
  const { closed, moved } = changesToIssues();
  const fixed = new Set(closed.map(issueOf));
  for (const f of memory.findings)
    if (f.state === "open" || f.state === "accepted" || f.note) fixed.delete(issueOf(f));
  // The checker applies a reply to all findings of one contract together, or to none of them.
  for (const [contract, batch] of Map.groupBy(heard?.judged ?? [], ({ finding }) => finding.contract)) {
    const { verdict } = batch[0]!;
    if (!("unfinished" in verdict)) continue;
    const issues = new Set(batch.map(({ finding }) => `issue ${issueOf(finding)}`));
    missing.set(
      contract,
      `Your reply is still pending for ${new Intl.ListFormat("en").format(issues)}. ${verdict.unfinished}`,
    );
  }
  numberIssues(open, memory.findings);
  const unfinished: Report["unfinished"] = [...missing, ...coordinator.missing].map(([name, why]) => ({
    name,
    why,
  }));
  unfinished.push(...moves);
  if (!unfinished.length && reviews.size) memory.remember(snapshot, plan.paths);
  memory.save();
  const broken = new Set(openIn().map(({ contract }) => contract));
  const pending = new Set(missing.keys());
  for (const { finding } of ambiguous) pending.add(finding.contract);
  if (reply && !heard) for (const finding of original) pending.add(finding.contract);
  if (plan.rulesChanged && !answers.clashes) for (const contract of governing) pending.add(contract.id);
  if (!answers.open) for (const id of broken) pending.add(id);
  const results: Report["results"] = governing.map(({ id }) => ({
    id,
    result: pending.has(id) ? "not finished" : broken.has(id) ? "broken" : "kept",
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
  const status = open.length ? 1 : unfinished.length || !reviews.size ? 2 : 0;
  return {
    plan,
    results,
    status,
    open,
    accepted,
    closed,
    fixed: [...fixed],
    moved,
    unfinished,
    heard,
    clashes,
    cost,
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
