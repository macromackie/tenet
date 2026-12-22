import { Schema } from "effect";
import { posix } from "node:path";
import { task, type Command } from "./shell-commands.ts";
import { configRoot, configPath } from "./mise-discovery.ts";
import { payload } from "./embedded-programs.ts";

const list = Schema.Union([Schema.String, Schema.Array(Schema.String)]);
const Task = Schema.Struct({
  run: Schema.optionalKey(list),
  depends: Schema.optionalKey(list),
  dir: Schema.optionalKey(Schema.String),
  extends: Schema.optionalKey(Schema.String),
});
const table = Schema.Record(Schema.String, Schema.Union([Schema.String, Task]));
export const Mise = Schema.Struct({
  tasks: Schema.optionalKey(table),
  task_templates: Schema.optionalKey(table),
  tools: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

type Registry = {
  tools: Map<string, unknown>;
  commands: Map<string, Command[]>;
  gaps: string[];
  register(key: string): void;
  add(key: string, block: ReturnType<typeof payload>): void;
};
type Config = { path: string; text: string; data: typeof Mise.Type };
function array(value?: string | readonly string[]) {
  return typeof value === "string" ? [value] : (value ?? []);
}
function specification(value: string | typeof Task.Type) {
  return typeof value === "string" ? { run: value } : value;
}

function locations({ path, text }: Config, name: string) {
  const lines = text.split("\n");
  const headers = ["[tasks." + name + "]", '[tasks."' + name + '"]', "[tasks.'" + name + "']"];
  let start = Math.max(
    0,
    lines.findIndex((line) => headers.includes(line.trim())),
  );
  return (command: string) => {
    const first = command.trim().split("\n")[0] ?? "";
    const row = lines.findIndex((line, i) => i >= start && line.includes(first));
    if (row >= 0) start = row;
    return { path, line: start + 1, column: 1 };
  };
}

function define(graph: Registry, config: Config, name: string, spec: typeof Task.Type) {
  const { path } = config;
  const cwd = configRoot(path);
  const key = task(cwd, "mise", name);
  graph.register(key);
  const dir = configPath(cwd, spec.dir ?? ".");
  if (!dir) {
    graph.gaps.push(path + ": unresolved task directory for " + name);
    return;
  }
  const locate = locations(config, name);
  const base = posix.relative(dir, cwd) || ".";
  for (const dep of array(spec.depends)) {
    const block = payload("mise run " + dep, locate(dep), cwd);
    for (const command of block.commands) command.dependency = true;
    graph.add(key, block);
  }
  for (const command of array(spec.run))
    graph.add(
      key,
      payload(command.replaceAll(/\{\{\s*config_root\s*\}\}/gu, base), locate(command), dir),
    );
}

export class MiseTasks {
  private readonly templates = new Map<string, typeof Task.Type>();
  private readonly pending: { config: Config; name: string; spec: typeof Task.Type }[] = [];

  register(graph: Registry, config: Config) {
    const { data } = config;
    for (const [name, value] of Object.entries(data.task_templates ?? {}))
      this.templates.set(name, specification(value));
    for (const [key, value] of Object.entries(data.tools ?? {})) graph.tools.set(key, value);
    for (const [name, raw] of Object.entries(data.tasks ?? {})) {
      const spec = specification(raw);
      if (spec.extends) this.pending.push({ config, name, spec });
      else define(graph, config, name, spec);
    }
  }

  resolve(graph: Registry) {
    for (const { config, name, spec } of this.pending.splice(0)) {
      const parent = this.templates.get(spec.extends ?? "");
      if (!parent) graph.gaps.push(config.path + ": unknown template " + spec.extends);
      else define(graph, config, name, { ...parent, ...spec });
    }
  }
}
