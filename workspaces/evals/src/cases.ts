import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { freeze, type Snapshot } from "@tenet/cli/git";
import { startingContracts } from "@tenet/cli/cli";
import { isContractPath, parseContract } from "@tenet/cli/contracts";
import type { Expected } from "./grade.ts";

export type Files = Record<string, string>;
export function callerContract(applies: string, request = "[REQUEST.md](../REQUEST.md)") {
  return `---
applies: "${applies}"
---
# Keep the behavior callers rely on

Meet the request in ${request}. Preserve behavior outside it, including errors and repeated use.
Pick a promise in the request that the example skips and trace one input that could break it.

## Why

Two public operations can reach the same decision with different inputs.

## Bad

A date filter works on the first page. Following the next link drops it.

## Good

Every page respects the filter. Without one, the caller still gets all dates.
`;
}

export function starterFiles(moduleMap?: string): Files {
  return Object.fromEntries(
    Object.entries(startingContracts(moduleMap)).map(([name, text]) => [`.contracts/${name}.md`, text]),
  );
}

// Use the CLI's matcher. An editor can only act on rules for files it can change.
export function authorRules(files: Files, paths: string[]) {
  const rules = [];
  for (const [path, source] of Object.entries(files)) {
    if (!isContractPath(path)) continue;
    const rule = parseContract(path, source);
    if (!rule || typeof rule === "string") throw new Error(`Invalid contract ${path}: ${rule}`);
    if (paths.some(rule.governs)) rules.push(rule);
  }
  return rules;
}

export function changed(before: Files, after: Files) {
  return Object.keys(after).filter((path) => before[path] !== after[path]);
}

export function changedFiles({ from: before, to: after }: { from: Files; to: Files }) {
  return Object.fromEntries(changed(before, after).map((path) => [path, after[path]!]));
}

type Edit = { replace: string; with: string };
type Variant = { change: Case["change"]; because: string };
export type Case = {
  about: string;
  set: "tune" | "hold";
  breaks: Expected[];
  also?: Expected[];
  repair?: Case["change"];
  incomplete?: Variant;
  regression?: Variant;
  change: Record<string, string | null | Edit[] | { move: string }>;
};
const HERE = join(import.meta.dirname, "..");
const starters = starterFiles(readFileSync(join(HERE, "modules.md"), "utf8").trimEnd() + "\n\n");
export const read = <T>(folder: string, name: string) =>
  Bun.YAML.parse(readFileSync(join(HERE, folder, `${name}.yaml`), "utf8")) as T;
export const names = (folder: string) =>
  readdirSync(join(HERE, folder)).map((file) => file.replace(/\.yaml$/, ""));

/** A repository on a branch that holds the change, as an agent would leave it. */
function build(root: string, { change }: Case) {
  cpSync(join(HERE, "repository"), root, { recursive: true });
  // The rules of the made-up app are its own and the ones Tenet starts every repository with.
  renameSync(join(root, "contracts"), join(root, ".contracts"));
  for (const [name, text] of Object.entries(starters)) {
    const file = join(root, name);
    if (!existsSync(file)) writeFileSync(file, text);
  }
  startChange(root, change);
}

function startChange(root: string, change: Case["change"]) {
  const git = (...args: string[]) => {
    const identity = ["-c", "user.name=eval", "-c", "user.email=eval@example.com"];
    const { success, stderr } = Bun.spawnSync(["git", "-C", root, ...identity, ...args]);
    if (!success) throw new Error(stderr.toString());
  };
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("checkout", "-qb", "change");
  applyChanges(root, change);
}

export function applyChanges(root: string, change: Case["change"]) {
  for (const [path, edit] of Object.entries(change)) {
    const file = join(root, path);
    if (edit === null) rmSync(file);
    else {
      mkdirSync(dirname(file), { recursive: true });
      if (typeof edit === "object" && "move" in edit) renameSync(join(root, edit.move), file);
      else
        writeFileSync(file, typeof edit === "string" ? edit : apply(readFileSync(file, "utf8"), edit, path));
    }
  }
}

export function apply(text: string, edits: Edit[], path: string): string {
  let result = text;
  for (const edit of edits) {
    if (!edit.replace || result.split(edit.replace).length !== 2)
      throw new Error(
        `Expected exactly one match in ${path} for ${JSON.stringify(edit.replace.slice(0, 80))}`,
      );
    result = result.replace(edit.replace, () => edit.with);
  }
  return result;
}

export type Trial = { name: string; known: Case; variant: "broken" | "fixed" | "incomplete" | "unrelated" };

export function trials(name: string, known: Case, family: boolean): Trial[] {
  const base: Trial = { name, known, variant: "broken" };
  if (!family) return [base];
  if (!known.incomplete || !known.repair || known.breaks.length !== 1)
    throw new Error(`Missing family for ${name}`);
  return [
    base,
    { ...base, variant: "fixed" },
    { ...base, variant: "incomplete" },
    { ...base, variant: "unrelated" },
  ];
}

export const unrelatedEdit = {
  "README.md": [{ replace: "# Toolshed", with: "# Toolshed at Harbour Tool Library" }],
};

/** A partial repair or a regression can expose the same fault in a new caller. */
export function applyVariant(root: string, known: Case, { change, because }: Variant) {
  applyChanges(root, change);
  const original = known.breaks[0]!;
  const paths = [...new Set([...original.paths, ...Object.keys(change)])];
  return [{ ...original, paths, because }];
}

function checkout() {
  return mkdtempDisposableSync(join(tmpdir(), "tenet-eval-"));
}

export async function withDraft<T>(
  base: Files,
  draft: Case["change"],
  run: (snapshot: Snapshot) => Promise<T>,
) {
  using folder = checkout();
  applyChanges(folder.path, base);
  startChange(folder.path, draft);
  using snapshot = freeze(folder.path);
  return await run(snapshot);
}

export function prepare({ name, known, variant }: Trial) {
  const folder = checkout();
  const root = folder.path;
  try {
    build(root, known);
    let expected = known.breaks;
    if (variant === "fixed") {
      applyChanges(root, known.repair!);
      expected = [];
    }
    if (variant === "incomplete") expected = applyVariant(root, known, known.incomplete!);
    if (variant === "unrelated") applyChanges(root, unrelatedEdit);
    return {
      root,
      expected,
      also: variant === "fixed" ? [] : (known.also ?? []),
      [Symbol.dispose]: () => folder.remove(),
    };
  } catch (error) {
    folder.remove();
    throw new Error(`Cannot build ${name}/${variant}`, { cause: error });
  }
}
