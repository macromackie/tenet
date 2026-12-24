// Recheck saved edits after correcting a test. Preserve the original time, cost and stopping decision.
import { summarizeWorkflows } from "../report.ts";
import { assess, assignment, handoff, verdict, workflows, type Pair } from "./run.ts";

export async function replay(pair: Pair) {
  const work = workflows.find((w) => w.task.name === pair.name);
  if (!work) throw new Error(`Unknown workflow: ${pair.name}`);
  const job = assignment(work);
  for (const arm of [pair.alone, pair.assisted]) {
    const first = { ...job.draft, ...arm.first.changes };
    const next = { ...first, ...arm.next.changes };
    for (const [stage, checks] of [
      [arm.first, await assess(job, first)],
      [arm.next, await assess(handoff(job, work.task, first), next)],
    ] as const) {
      if (!stage.changes) throw new Error("This run did not save the changed files.");
      Object.assign(stage, verdict(stage, checks));
    }
  }
}

if (import.meta.main) {
  const pairs: Pair[] = [];
  for (const path of Bun.argv.slice(2)) pairs.push(...((await Bun.file(path).json()) as Pair[]));
  if (!pairs.length) throw new Error("Pass one or more saved workflow JSON files.");
  for (const pair of pairs) await replay(pair);
  summarizeWorkflows(pairs);
}
