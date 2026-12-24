import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startingContracts } from "@tenet/cli/cli";
import type { Expected } from "./grade.ts";

type Edit = { replace: string; with: string };
export type Case = {
  about: string;
  set: "tune" | "hold";
  breaks: Expected[];
  also?: Expected[];
  repair?: Case["change"];
  incomplete?: { change: Case["change"]; because: string };
  change: Record<string, string | null | Edit[] | { move: string }>;
};
const HERE = join(import.meta.dirname, "..");
const starters = startingContracts(readFileSync(join(HERE, "modules.md"), "utf8").trimEnd() + "\n\n");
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
    const file = join(root, ".contracts", `${name}.md`);
    if (!existsSync(file)) writeFileSync(file, text);
  }
  startChange(root, change);
}

export function startChange(root: string, change: Case["change"]) {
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

export function prepare({ name, known, variant }: Trial) {
  const root = mkdtempSync(join(tmpdir(), "tenet-eval-"));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  try {
    build(root, known);
    let expected = known.breaks;
    if (variant === "fixed") {
      applyChanges(root, known.repair!);
      expected = [];
    }
    if (variant === "incomplete") {
      applyChanges(root, known.incomplete!.change);
      expected = [{ ...known.breaks[0]!, because: known.incomplete!.because }];
    }
    if (variant === "unrelated")
      applyChanges(root, {
        "README.md": [{ replace: "# Toolshed", with: "# Toolshed at Harbour Tool Library" }],
      });
    return { root, expected, also: variant === "fixed" ? [] : (known.also ?? []), [Symbol.dispose]: cleanup };
  } catch (error) {
    cleanup();
    throw new Error(`Cannot build ${name}/${variant}`, { cause: error });
  }
}
