import { isDeepStrictEqual } from "node:util";
import { apply, type Files } from "../cases.ts";
import { evaluate } from "../sandbox.ts";

export type Edit = [file: string, replace: string, replacement: string];
export type Check = { name: string; run: string; expected: unknown };

type Request = {
  request: string;
  example: Check;
  verify: Check[];
  fix: Edit[];
};
export type Task = Request & { name: string; draft: Edit[]; next: Request };
export type Project = {
  name: string;
  files: Files;
  examples: Check[];
  preserve: Check[];
  tasks: Task[];
};

export function check(name: string, run: string, expected: unknown): Check {
  return { name, run, expected };
}

export function patch(files: Files, edits: Edit[]) {
  const updated = { ...files };
  for (const [path, replace, replacement] of edits) {
    if (path !== "README.md" && !/^src\/[a-zA-Z0-9_-]+\.js$/.test(path))
      throw new Error("Edit only README.md or src/<name>.js");
    if (!Object.hasOwn(updated, path) && replace === "") updated[path] = replacement;
    else updated[path] = apply(updated[path] ?? "", [{ replace, with: replacement }], path);
  }
  return updated;
}

export function exercise(files: Files, run: string) {
  return evaluate(`const app = await import("./src/index.js");\n${run}`, (path) => {
    if (!Object.hasOwn(files, path) || !path.startsWith("src/")) throw new Error(`Unknown module ${path}`);
    return files[path]!;
  });
}

export async function runCheck(files: Files, { run, expected }: Check) {
  const actual = await exercise(files, run);
  return { actual, passed: isDeepStrictEqual(actual, expected) };
}

export async function failures(files: Files, checks: Check[]) {
  const failed: string[] = [];
  for (const probe of checks) {
    try {
      const { actual, passed } = await runCheck(files, probe);
      if (!passed) failed.push(`${probe.name}: got ${JSON.stringify(actual)?.slice(0, 300)}`);
    } catch (error) {
      failed.push(`${probe.name}: ${String(error).slice(0, 300)}`);
    }
  }
  return failed;
}
