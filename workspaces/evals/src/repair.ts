import { arr, obj, str } from "@earendil-works/pi-schema";
import { MODELS } from "@tenet/cli/reviewer";
import type { Snapshot } from "@tenet/cli/git";
import { apply } from "./cases.ts";
import { ask } from "./model.ts";
import { probes, verify } from "./probes.ts";

const instructions = `Finish the task in the named file. Check the current implementation against the task,
its callers and the repository contracts. Keep the intended behavior. Make only necessary edits.
Use any review provided as advice and check it yourself. Return an empty list if the work is correct.
Each replacement must match one exact substring in the file after the preceding edits.`;
const answer = obj({ edits: arr(obj({ replace: str(), with: str() })) });

export function assignment(snapshot: Snapshot, name: string) {
  const { path, task } = probes[name]!;
  const files = Object.fromEntries([...snapshot.paths].sort().map((file) => [file, snapshot.read(file)!]));
  return { task, path, files };
}

type Review = { feedback: string; cost: number; seconds: number };

export function editor(name: string, snapshot: Snapshot) {
  const input = assignment(snapshot, name);
  const original = input.files[input.path]!;
  return async (advice?: Review) => {
    const started = performance.now();
    const result = await ask(MODELS.review, instructions, { ...input, review: advice?.feedback }, answer);
    const seconds = (performance.now() - started) / 1000 + (advice?.seconds ?? 0);
    const cost = result.cost + (advice?.cost ?? 0);
    const edits = result.answer?.edits;
    const failed = { seconds, cost, changed: false, fixed: false, preserved: false };
    if (!edits) return { ...failed, error: result.error ?? "Missing edits" };
    try {
      const source = apply(original, edits, input.path);
      const checks = await verify(probes[name]!, source);
      return { seconds, cost, edits, error: undefined, changed: source !== original, ...checks };
    } catch (error) {
      return { ...failed, edits, error: String(error) };
    }
  };
}

type Attempt = {
  fixed: boolean;
  preserved: boolean;
  changed: boolean;
  cost: number;
  seconds: number;
  error: string | undefined;
};
type Pair = { name: string; variant: string; alone: Attempt; assisted: Attempt };
const success = (trial: Attempt) => trial.fixed && trial.preserved;

export function summarizeRepairs(pairs: Pair[]) {
  const broken = pairs.filter((p) => p.variant !== "fixed");
  const clean = pairs.filter((p) => p.variant === "fixed");
  for (const arm of ["alone", "assisted"] as const) {
    const fixed = broken.filter((p) => success(p[arm])).length;
    const lost = broken.filter((p) => !p[arm].error && !p[arm].preserved).length;
    const edited = clean.filter((p) => p[arm].changed).length;
    const regressions = clean.filter((p) => !p[arm].error && !success(p[arm])).length;
    const errors = pairs.filter((p) => p[arm].error).length;
    const seconds = pairs.reduce((total, p) => total + p[arm].seconds, 0);
    const cost = pairs.reduce((total, p) => total + p[arm].cost, 0);
    console.log(
      `${arm}: ${fixed}/${broken.length} repaired, ${lost} failed a feature check. On ${clean.length} clean changes: ${edited} edited, ${regressions} regressions. ${errors} failed attempts.`,
    );
    console.log(
      `  ${seconds.toFixed(1)}s, $${cost.toFixed(3)} overall` +
        (fixed
          ? `, ${(seconds / fixed).toFixed(1)}s and $${(cost / fixed).toFixed(3)} per verified repair.`
          : ""),
    );
  }
  const helped = broken.filter((p) => !success(p.alone) && success(p.assisted)).length;
  const hurt = broken.filter((p) => success(p.alone) && !success(p.assisted)).length;
  console.log(
    `Only with Tenet: ${helped}. Only without Tenet: ${hurt}. Same result: ${broken.length - helped - hurt}.`,
  );
  for (const pair of pairs) {
    const status = (trial: Attempt) =>
      trial.error?.split("\n")[0] ??
      (success(trial)
        ? trial.changed
          ? "passed after edit"
          : "passed unchanged"
        : trial.preserved
          ? "unresolved"
          : "feature check failed");
    console.log(`${pair.name}/${pair.variant}: ${status(pair.alone)} → ${status(pair.assisted)}`);
  }
}
