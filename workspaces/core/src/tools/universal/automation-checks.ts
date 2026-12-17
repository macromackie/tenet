import { posix } from "node:path";
import { Effect } from "effect";
import { automation, type Automation } from "../../contracts/index.ts";
import {
  resolveTsConfig,
  type ResolvedTsConfig,
  compilerIncludes,
  matches,
  type Command,
  js,
  workflowPath,
} from "../../graph/index.ts";
import type { Inspection, RegressionCheck } from "../inspection.ts";

function checkPaths({ argv, cwd }: Command, path: string, implicit: boolean) {
  const targets: string[] = [];
  const ignore: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--ignore-pattern") ignore.push(argv[++i] ?? "");
    else if (/^(?:--config|-c|--format|-f|-s|--shell|-e|--exclude|--ext)$/u.test(arg)) i++;
    else if (!arg.startsWith("-") && arg !== "check") targets.push(arg);
  }
  return inScope(targets, ignore, path, cwd, implicit);
}
function inScope(
  targets: string[],
  ignore: string[],
  path: string,
  cwd: string,
  implicit: boolean,
) {
  const covers = (value: string) => matches(path, cwd, value);
  if (ignore.some(covers)) return false;
  return targets.length ? targets.some(covers) : implicit && covers(".");
}

function projectOf({ argv, cwd }: Command) {
  const index = argv.findIndex((a) => a === "-p" || a === "--project");
  const project =
    index < 0 ? argv.find((a) => a.startsWith("--project="))?.slice(10) : argv[index + 1];
  if (project)
    return posix.join(cwd, project.endsWith(".json") ? project : project + "/tsconfig.json");
  if (argv.some((a) => js.test(a))) return null;
  return posix.join(cwd, "tsconfig.json");
}

function inputs(data: Automation, includes: (path: string) => boolean) {
  const files = new Set([...data.imports.keys()].filter(includes));
  for (const path of files) for (const to of data.imports.get(path) ?? []) files.add(to);
  return files;
}

const compiler = Effect.fnUntraced(function* (check: Inspection, data: Automation, cmd: Command) {
  const path = projectOf(cmd);
  if (path && !check.ctx.snapshot.file(path)) {
    check.gaps.add(cmd.at.path + ": compiler project unavailable " + path);
    return;
  }
  const config = path ? yield* resolveTsConfig(check.ctx.snapshot, path) : null;
  if (config?.gaps.length) {
    for (const gap of config.gaps) check.gaps.add(gap);
    return;
  }
  return projection(cmd, data, path, config);
});
function flag({ argv }: Command, name: string, config: ResolvedTsConfig | null, fallback = false) {
  const i = argv.lastIndexOf("--" + name);
  if (i >= 0) return argv[i + 1] !== "false";
  return (config?.compilerOptions[name] ?? fallback) === true;
}
function projection(
  cmd: Command,
  data: Automation,
  path: string | null,
  config: ResolvedTsConfig | null,
) {
  if (flag(cmd, "noCheck", config)) return;
  const checkJs = flag(cmd, "checkJs", config);
  const allowJs = flag(cmd, "allowJs", config, checkJs);
  const files = inputs(data, (file) =>
    path && config ? compilerIncludes(file, path, config) : checkPaths(cmd, file, false),
  );
  return { files, allowJs, checkJs };
}

function linted(path: string, commands: Command[]) {
  return commands.some(
    (c) => /^(?:oxlint|eslint|biome)$/u.test(c.argv[0] ?? "") && checkPaths(c, path, true),
  );
}

function checked(path: string, commands: Command[], bin: string, implicit = false) {
  return commands.some((c) => c.argv[0] === bin && checkPaths(c, path, implicit));
}

type Compiler = NonNullable<Effect.Success<ReturnType<typeof compiler>>>;
function javascript(path: string, source: string, compilers: Compiler[], commands: Command[]) {
  if (
    checked(
      path,
      commands.filter((c) => c.argv[1] === "check"),
      "deno",
    )
  )
    return;
  if (/^(?:\s*#![^\n]*\n)?\s*\/\/\s*@ts-nocheck/u.test(source))
    return "TypeScript checking disabled";
  const projects = compilers.filter((c) => c.files.has(path));
  if (/\.[cm]?jsx?$/u.test(path)) {
    const pragma = /^\s*\/\/\s*@ts-check/mu.test(source);
    if (!projects.some((c) => c.allowJs && (c.checkJs || pragma)))
      return "No effective JavaScript type checking";
    return;
  } else if (!projects.length) return "Outside the executed TypeScript projects";
  if (!linted(path, commands)) return "Outside the executed lint scope";
  return;
}

function missing(
  path: string,
  text: string,
  data: Automation,
  projects: Compiler[],
  commands: Command[],
) {
  if (workflowPath.test(path))
    return checked(path, commands, "actionlint", true) ? null : "Missing workflow validation";
  if (js.test(path)) return javascript(path, text, projects, commands);
  if (path.endsWith(".py")) {
    if (!/^\d+\.\d+\.\d+$/u.test(String(data.graph.tools.get("python"))))
      return "Unpinned Python interpreter";
    if (!checked(path, commands, "ruff", true)) return "Outside the Python checks";
    return;
  }
  if (!checked(path, commands, "shellcheck")) return "Outside ShellCheck coverage";
  return;
}

const consequence = "Automation changes can reach execution without static validation.";
export const automationChecks: RegressionCheck = {
  inspect: Effect.fnUntraced(function* (check) {
    const data = yield* automation(check.ctx);
    for (const gap of data.graph.gaps) check.gaps.add(gap);
    const commands = data.checked.commands.filter((c) => !c.suppressed);
    const projects: Compiler[] = [];
    for (const cmd of commands.filter((c) => c.argv[0] === "tsc")) {
      const result = yield* compiler(check, data, cmd);
      if (result) projects.push(result);
    }
    const files = [...data.candidates, ...data.graph.workflows.map((w) => w.path)];
    for (const path of files) {
      const source = yield* check.text(path);
      if (source === null) continue;
      const problem = missing(path, source, data, projects, commands);
      if (!problem) continue;
      if (unresolved(data, check, path)) check.limitation(path + ": unresolved checking scope");
      else check.fail(path, problem, consequence, path + ":" + problem);
    }
    embedded(check, data);
  }),
};
function unresolved(data: Automation, check: Inspection, path: string) {
  return (
    (js.test(path) && check.gaps.size > 0) ||
    [...data.checked.unresolved.keys()].some((prefix) => path.startsWith(prefix))
  );
}
function embedded(check: Inspection, data: Automation) {
  for (const item of data.graph.programs) {
    if (item.substantial && !item.checked)
      check.fail(
        item.at,
        "Unchecked embedded " + item.language + " program",
        consequence,
        item.at.path + ":" + item.language,
        "Extract this program into a checked source file.",
      );
  }
}
