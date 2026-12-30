import { parseContract } from "@tenet/cli/contracts";
import { apply, changed, names, read, type Files } from "../cases.ts";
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
  "eleventh",
  "twelfth",
  "thirteenth",
  "fourteenth",
  "fifteenth",
  "sixteenth",
  "seventeenth",
  "eighteenth",
  "nineteenth",
  "twentieth",
] as const;

type Task = { request: string; check: string };
type Incident = Task & {
  name: string;
  set: "tune" | "hold" | "fresh" | "history" | "review" | (typeof batches)[number];
  before: string;
  review?: string;
  after: string;
  example: string;
  tests?: string;
  preserve: string;
  next?: Task[];
};
type Package = { repo: string; source: string; contract?: string };
export type Case = Incident & Package;

export function incidents() {
  return names("incidents")
    .sort()
    .flatMap((file) => {
      const { repo, source, contract, cases } = read<Package & { cases: Incident[] }>("incidents", file);
      if (contract !== undefined && !contract.trim()) throw new Error(`${file}: empty package contract.`);
      return cases.map((item) => {
        const projectRule = ["history", "nineteenth", "twentieth", "review"].includes(item.set);
        if ((item.set === "review") !== !!item.review)
          throw new Error(`${file}: only review cases require a reviewed commit.`);
        if ("contract" in item || projectRule !== (contract !== undefined))
          throw new Error(`${file}: unexpected or missing package contract for ${item.set}.`);
        return { ...item, repo, source, ...(contract && { contract }) };
      });
    });
}

export function selectIncidents(set: string | undefined, names: string[], partial: boolean) {
  if (set && names.length) throw new Error("Choose a set or named cases.");
  if (new Set(names).size !== names.length) throw new Error("Select each incident only once.");
  const patches = partial ? partials() : undefined;
  const available = incidents().filter((task) => !patches || patches.has(task.name));
  const selected = names.length
    ? names.map((name) => {
        const task = available.find((t) => t.name === name);
        if (!task) throw new Error(partial ? `No partial repair for ${name}.` : `Unknown incident: ${name}`);
        return task;
      })
    : available.filter((t) => (set === "all" ? !t.review : t.set === (set ?? "tune")));
  if (!selected.length) throw new Error("No matching cases.");
  if (selected.some((task) => task.review) && selected.some((task) => !task.review))
    throw new Error("Run reviewed diffs separately from implementation tasks.");
  return selected;
}

export async function verify(files: Files, task: Case, next?: Task) {
  const example = await execute(files, task.example, task.tests);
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

function fails(run: { ok: boolean; output: string }) {
  return !run.ok && /(^|\n)AssertionError(:|$)/m.test(run.output);
}

// Reconstruct each PR from its own parent. The editor can only change existing source files.
export async function upstream(task: Case, start: Files, revision: "review" | "accepted") {
  const sha = revision === "review" ? task.review : task.after;
  if (!sha) throw new Error(`Missing reviewed commit for ${task.name}.`);
  const files = await loadSource(task, sha);
  const edits = changed(start, files);
  if (
    !edits.length ||
    Object.keys(start).some((path) => !(path in files)) ||
    (task.review && edits.some((path) => !(path in start)))
  )
    throw new Error(`${task.name}: expected a nonempty patch to existing files.`);
  if (task.contract) {
    const rule = parseContract(".contracts/package.md", task.contract);
    if (!rule || typeof rule === "string" || !edits.some(rule.governs))
      throw new Error(`${task.name}: the package contract must cover the ${revision} patch.`);
  }
  const checks = await verify(files, task);
  if (revision === "review" && !(checks.example.ok && checks.preserved.ok && fails(checks.requested)))
    throw new Error(`${task.name}: the review draft must fail only the hidden behavior assertion.`);
  return { files, checks };
}

export async function certify(task: Case) {
  const { repo, name, before, review, after } = task;
  const start = await loadSource(task);
  const original = await verify(start, task);
  const incomplete = partials().has(name) ? (await partial(task, start)).checks : undefined;
  const reviewed = review ? (await upstream(task, start, "review")).checks : undefined;
  const { files: accepted, checks: fixed } = await upstream(task, start, "accepted");
  const followUps = [];
  for (const next of task.next ?? []) followUps.push(await execute(accepted, next.check));
  const valid =
    original.example.ok &&
    original.preserved.ok &&
    (reviewed !== undefined || fails(original.requested)) &&
    (!incomplete || task.set !== "history" || (incomplete.preserved.ok && fails(incomplete.requested))) &&
    fixed.correct &&
    followUps.every(fails);
  return { name, repo, before, review, after, valid, original, incomplete, reviewed, fixed, followUps };
}
