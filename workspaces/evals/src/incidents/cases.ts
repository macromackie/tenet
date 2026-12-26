import { apply, names, read, type Files } from "../cases.ts";
import { execute, loadSource } from "./environment.ts";

export const batches = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
] as const;

type Task = { request: string; check: string };
type Incident = Task & {
  name: string;
  set: "tune" | "hold" | "fresh" | (typeof batches)[number];
  before: string;
  after: string;
  example: string;
  preserve: string;
  next?: Task[];
};
type Package = { repo: string; source: string };
export type Case = Incident & Package;

export function incidents() {
  return names("incidents")
    .sort()
    .flatMap((file) => {
      const { repo, source, cases } = read<Package & { cases: Incident[] }>("incidents", file);
      return cases.map((item) => ({ ...item, repo, source }));
    });
}

export function selectIncidents(set: string | undefined, names: string[], partial: boolean) {
  if (set && names.length) throw new Error("Choose a set or named cases.");
  if (new Set(names).size !== names.length) throw new Error("Select each incident only once.");
  const available = incidents();
  const selected = names.length
    ? names.map((name) => {
        const task = available.find((t) => t.name === name);
        if (!task) throw new Error(`Unknown incident: ${name}`);
        return task;
      })
    : available.filter((t) => set === "all" || t.set === (set ?? "tune"));
  if (partial && selected.some((t) => t.set !== "tune"))
    throw new Error("Partial fixes are available only on the development set.");
  if (!selected.length) throw new Error("No matching cases.");
  return selected;
}

export async function verify(files: Files, task: Case, next?: Task) {
  const example = await execute(files, task.example);
  const requested = await execute(files, next?.check ?? task.check);
  const preserved = await execute(files, task.preserve);
  const earlier = next ? await execute(files, task.check) : undefined;
  const correct = example.ok && requested.ok && preserved.ok && (!earlier || earlier.ok);
  return { correct, example, requested, preserved, earlier };
}

type Patch = Record<string, { replace: string; with: string }[]>;

export function partials() {
  const patches = new Map<string, Patch>();
  for (const file of names("partials")) {
    for (const [name, patch] of Object.entries(read<Record<string, Patch>>("partials", file))) {
      if (patches.has(name)) throw new Error(`Duplicate patch: ${name}`);
      patches.set(name, patch);
    }
  }
  return patches;
}

function partialChanges(files: Files, name: string) {
  const patch = partials().get(name);
  if (!patch) throw new Error(`No partial repair for ${name}`);
  return Object.fromEntries(
    Object.entries(patch).map(([path, edits]) => {
      if (!Object.hasOwn(files, path)) throw new Error(`No such file: ${path}`);
      return [path, apply(files[path]!, edits, path)];
    }),
  );
}

export async function partial(task: Case, start: Files) {
  const changes = partialChanges(start, task.name);
  const files = { ...start, ...changes };
  const checks = await verify(files, task);
  if (!checks.example.ok || checks.correct)
    throw new Error(`${task.name} must pass its example and fail a hidden check.`);
  return { files, checks, changes };
}

// Require a behavioral failure on the parent. A missing dependency cannot certify a case.
export async function certify(task: Case) {
  const { repo, source, name, before, after } = task;
  const start = await loadSource(repo, source, before);
  const original = await verify(start, task);
  const incomplete = task.set === "tune" ? (await partial(task, start)).checks : undefined;
  const accepted = await loadSource(repo, source, after);
  const fixed = await verify(accepted, task);
  const followUps = [];
  for (const next of task.next ?? []) followUps.push(await execute(accepted, next.check));
  const fails = (run: { ok: boolean; output: string }) =>
    !run.ok && /(^|\n)AssertionError(:|$)/m.test(run.output);
  const valid =
    original.example.ok &&
    original.preserved.ok &&
    fails(original.requested) &&
    fixed.correct &&
    followUps.every(fails);
  return { name, repo, before, after, valid, original, incomplete, fixed, followUps };
}
