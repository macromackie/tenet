import { includes, testRun, type Selection } from "./test-selection.ts";
import type { TestFact } from "./test-facts.ts";
import { workflow, type WorkflowFacts } from "./workflow-context.ts";
import { configRoot, targets, selectors, fileTask } from "./mise-discovery.ts";
import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { metadata } from "../resolution/node-manifest.ts";
import { shell, task, type Command } from "./shell-commands.ts";
import { payload, rustPrograms, type EmbeddedProgram } from "./embedded-programs.ts";
import { expansion, type Call } from "./expansion.ts";
import { Mise, MiseTasks } from "./mise-tasks.ts";

const table = Schema.Record(Schema.String, Schema.String);

const Package = Schema.Struct({
  scripts: Schema.optionalKey(table),
  bin: Schema.optionalKey(Schema.Union([Schema.String, table])),
});
export const workflowPath = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
export const manifest =
  /(?:^|\/)(?:package\.json|\.?mise\.toml|(?:\.config\/mise|\.mise)\/config\.toml)$/u;
export const js = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const location = (path: string) => ({ path, line: 1, column: 1 });

export class Execution {
  readonly mise = new MiseTasks();
  readonly commands = new Map<string, Command[]>();
  readonly roots = new Set<string>();
  readonly tasks = new Map<string, string>();
  readonly entries = new Set<string>();
  readonly workflows: WorkflowFacts[] = [];
  readonly programs: EmbeddedProgram[] = [];
  readonly gaps: string[] = [];
  readonly searched = new Set<string>();
  readonly tools = new Map<string, unknown>();

  expand = expansion(this);

  invocations(cmd: Command): Call[] {
    if (cmd.argv[0] !== "mise" || cmd.argv[1] !== "run")
      return [{ key: resolveCommand(this, cmd), cmd }];
    return selectors(cmd.argv).flatMap<Call>((args) => {
      const keys = targets(this, cmd.cwd, args[0] ?? "");
      const call = { ...cmd, argv: ["mise", "run", ...args] };
      return keys.length
        ? keys.map((key) => ({ key, cmd: call }))
        : [{ key: undefined, cmd: call }];
    });
  }

  add(key: string, block: ReturnType<typeof payload>) {
    this.commands.getOrInsertComputed(key, () => []).push(...block.commands);
    this.programs.push(...block.programs);
    this.gaps.push(...block.gaps);
  }

  register(key: string, target = key) {
    this.roots.add(target);
    this.tasks.set(key, target);
  }

  file(path: string) {
    const match = fileTask.exec(path);
    if (!match?.[1]) return;
    const cwd = path.slice(0, match.index) || ".";
    this.register(task(cwd, "mise", match[1].replaceAll("/", ":")), path);
  }

  manual(path: string, text: string) {
    const commands: Command[] = [];
    let block = false;
    for (const [i, line] of text.split("\n").entries()) {
      if (/^\s*```/u.test(line)) {
        block = !block;
        continue;
      }
      const snippets = block ? [line] : Array.from(line.matchAll(/`([^`]+)`/gu), (m) => m[1] ?? "");
      for (const snippet of snippets)
        commands.push(
          ...shell(snippet.trim().replace(/^\$\s+/u, ""), { path, line: i + 1, column: 1 }),
        );
    }
    this.commands.set(path, commands);
    this.roots.add(path);
  }
}

function scripts(graph: Execution, path: string, data: typeof Package.Type) {
  const cwd = posix.dirname(path);
  const bins = typeof data.bin === "string" ? [data.bin] : Object.values(data.bin ?? {});
  for (const bin of bins) {
    const file = posix.join(cwd, bin);
    graph.entries.add(file);
    graph.roots.add(file);
  }
  for (const [name, run] of Object.entries(data.scripts ?? {})) {
    const key = task(cwd, "package", name);
    graph.register(key);
    graph.add(key, payload(run, location(path), cwd));
  }
}

export const register = Effect.fnUntraced(function* (graph: Execution, path: string, text: string) {
  if (path.endsWith(".rs")) {
    if (text.includes("python")) graph.add(path, rustPrograms(path, text));
  } else if (workflowPath.test(path)) {
    const job = yield* workflow(path, text);
    graph.workflows.push(job);
    graph.roots.add(path);
    graph.add(path, job);
  } else if (path.endsWith("package.json")) {
    scripts(graph, path, yield* metadata(path, text, Package));
  } else if (manifest.test(path)) {
    graph.mise.register(graph, { path, text, data: yield* metadata(path, text, Mise) });
  } else if (path.endsWith(".md")) {
    graph.manual(path, text);
  } else {
    graph.file(path);
    graph.add(path, payload(text, location(path), fileTask.test(path) ? configRoot(path) : "."));
  }
});

export function executable(path: string, executableBit: boolean) {
  if (fileTask.test(path)) return executableBit || /\.(?:[cm]?[jt]sx?|sh|bash|py)$/u.test(path);
  if (!/(?:^|\/)(?:scripts|tooling|\.config|\.github\/scripts)\//u.test(path)) return false;
  return (
    js.test(path) || /\.(?:sh|bash|zsh|py)$/u.test(path) || (executableBit && !posix.extname(path))
  );
}

export function resolveCommand(graph: Execution, cmd: Command) {
  const name = taskName(cmd);
  if (name && cmd.argv[0] === "mise") {
    const id = name.slice(task(cmd.cwd, "mise", "").length);
    return targets(graph, cmd.cwd, id)[0];
  }
  const target = name && graph.tasks.get(name);
  if (target) return target;
  return entry(cmd)?.path;
}

function traverse(graph: Execution, roots: Iterable<string>, imports: Map<string, string[]>) {
  const reached = new Set(roots);
  const commands: Command[] = [];
  const unresolved = new Map<string, string>();
  for (const id of reached) {
    for (const to of imports.get(id) ?? []) reached.add(to);
    for (const cmd of graph.commands.get(id) ?? []) {
      commands.push(cmd);
      const files = graph.invocations(cmd).flatMap(({ key }) => (key ? [key] : []));
      if (files.length) {
        files.forEach((key) => reached.add(key));
        continue;
      }
      const dynamic = entry(cmd)?.dynamic;
      if (dynamic && !id.endsWith(".md")) {
        const prefix = dynamic.slice(0, dynamic.search(/[\x24`*?]/u));
        unresolved.set(prefix, cmd.at.path + ":" + cmd.at.line + " dynamic invocation");
      }
    }
  }
  return { reached, commands, unresolved };
}

function verificationRoots(graph: Execution) {
  const roots = new Set(graph.workflows.map((w) => w.path));
  const fallback = new Set<string>();
  let explicit = false;
  for (const [key, target] of graph.tasks) {
    if (/:(?:check|verify|ci)$/u.test(key)) {
      explicit = true;
      roots.add(target);
    } else if (/:(?:test|lint|typecheck|static|shellcheck)$/u.test(key)) fallback.add(target);
  }
  return explicit ? roots : new Set([...roots, ...fallback]);
}

type Inventory = {
  graph: Execution;
  imports: Map<string, string[]>;
  tests: ReadonlyMap<string, readonly TestFact[]>;
  selection: Selection[];
  testGaps: string[];
};
export function verification({ graph, imports, tests, selection, testGaps }: Inventory) {
  graph.mise.resolve(graph);
  const checked = traverse(graph, verificationRoots(graph), imports);
  const runs = checked.commands.flatMap((c) => testRun(c) ?? []);
  for (const spec of [...runs, ...selection]) testGaps.push(...spec.gaps);
  const active = new Set<string>();
  for (const path of tests.keys()) {
    const selected = selection.every(
      (s) => (s.cwd !== "." && !path.startsWith(s.cwd + "/")) || includes(s, path),
    );
    if (!selected) continue;
    if (runs.length && !runs.some((s) => s.gaps.length || includes(s, path))) continue;
    active.add(path);
    graph.roots.add(path);
  }
  return { checked, runs, active, live: traverse(graph, graph.roots, imports) };
}

function taskName({ argv, cwd }: Command) {
  const [bin, sub, id] = argv;
  if (!bin || !sub) return;
  if (bin === "bun" && sub === "test") return;
  const name = sub === "run" ? (id ?? "$") : sub;
  if (bin === "mise") return task(cwd, bin, name);
  if (!/^(?:bun|npm|pnpm|yarn)$/u.test(bin)) return;
  return task(cwd, "package", name);
}

function script(args: string[]) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-") return;
    if (!a || a === "run" || a === "--") continue;
    if (/^(?:--loader|--require|-r|--import|--cwd|--config)$/u.test(a)) {
      i++;
      continue;
    }
    if (!a.startsWith("-")) return a;
  }
  return;
}
export function entry({ argv, cwd }: Command) {
  const [bin, ...args] = argv;
  if (!bin || cwd === "$") return;
  const interpreter = /^(?:bun|node|deno|tsx|ts-node|python[\d.]*|bash|sh|zsh|source|\.)$/u.test(
    bin,
  );
  let file: string | undefined = bin;
  if (interpreter) {
    if (args.some((a) => /^(?:-[ec]|--eval)$/u.test(a))) return;
    file = script(args);
  }
  if (!file) return;
  if (!interpreter && !/^(?:\.?\.?\/|[\w.-]+\/|\$)/u.test(file)) return;
  const path = posix.join(cwd, file);
  if (/[\x24`*?]/u.test(path)) return { dynamic: path };
  return { path };
}
