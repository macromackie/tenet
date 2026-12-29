// Review one fresh draft. Keep the trace after the disposable checkout goes away.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { freeze, type Snapshot } from "@tenet/cli/git";
import { plan } from "@tenet/cli/plan";
import { checkChange } from "@tenet/cli/check";
import { loadContracts } from "@tenet/cli/contracts";
import { Memory, tenetFolder } from "@tenet/cli/memory";
import { MODELS, type ModelChoice } from "@tenet/cli/reviewer";
import { tracesFolder, type Recorded } from "@tenet/cli/trace";
import { type Case, applyChanges } from "./cases.ts";
import { capture } from "./grade.ts";
import { stopIfDenied } from "./model.ts";

// A reused review may call a checker or leave no new trace at all.
export function watchTrace(folder: string) {
  const dir = tracesFolder(folder);
  const files = () => (existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".json")) : []);
  const before = new Set(files());
  return () => {
    const file = files().find((name) => !before.has(name));
    return file ? (JSON.parse(readFileSync(join(dir, file), "utf8")) as Recorded) : undefined;
  };
}

export async function checkDraft(
  snapshot: Snapshot,
  folder: string,
  models: ModelChoice = MODELS,
  stopAt = performance.now() + 110_000,
) {
  const started = performance.now();
  const report = await checkChange(
    { plan: plan(snapshot, loadContracts(snapshot), [], models), memory: new Memory(folder, "eval"), folder },
    { stopAt },
  );
  const seconds = (performance.now() - started) / 1000;
  for (const { why } of report.unfinished) stopIfDenied(why);
  const unfinished = report.unfinished.map(({ name, why }) => `${name}: ${why}`);
  if (report.status === 2 && !unfinished.length) unfinished.push("No review verdict");
  return { report, seconds, unfinished };
}

export async function review(
  snapshot: Snapshot,
  models: ModelChoice,
  repair?: Case["repair"],
  stopAt = performance.now() + 110_000,
) {
  const folder = tenetFolder(snapshot.root);
  const started = performance.now();
  const readTrace = watchTrace(folder);
  const { report, seconds, unfinished } = await checkDraft(snapshot, folder, models, stopAt);
  const trace = readTrace();
  const result = capture(report, trace?.agents ?? [], seconds);
  if (!trace) unfinished.push("Missing review trace");
  let resolution;
  if (repair && report.open.length && !unfinished.length) {
    applyChanges(snapshot.root, repair);
    using after = freeze(snapshot.root);
    const rerun = await checkDraft(after, folder, models);
    for (const why of rerun.unfinished) unfinished.push(`After scripted repair: ${why}`);
    resolution = {
      seconds: (performance.now() - started) / 1000,
      clear: rerun.report.status === 0,
      cost: report.cost + rerun.report.cost,
    };
  }
  return { ...result, trace, seconds, cost: report.cost, unfinished, resolution };
}
