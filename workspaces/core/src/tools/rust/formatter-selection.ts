import { posix } from "node:path";
import { Effect, Schema } from "effect";
import {
  Execution,
  register,
  configRoot,
  fileTask,
  miseFiles,
  type Command,
} from "../../graph/index.ts";
import { fingerprint, type Digest, type Snapshot } from "../../snapshot/index.ts";
import { contents } from "../inspection.ts";
import { invalid } from "../errors.ts";

const version = Schema.Union([Schema.String, Schema.Struct({ version: Schema.String })]);
const channel = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u;

function defaultPin(value: unknown) {
  if (Array.isArray(value)) {
    if (value.length !== 1) return;
    value = value[0];
  }
  if (!Schema.is(version)(value)) return;
  return typeof value === "string" ? value : value.version;
}

function candidates(snapshot: Snapshot, cwd: string) {
  const names = [
    ...miseFiles,
    "rust-toolchain",
    "rust-toolchain.toml",
    "rustfmt.toml",
    ".rustfmt.toml",
  ];
  const dirs = new Set<string>();
  for (let dir = cwd; ; dir = posix.dirname(dir)) {
    dirs.add(dir);
    if (dir === ".") break;
  }
  const files = [...dirs].flatMap((dir) => names.map((name) => posix.join(dir, name)));
  const tasks = snapshot.glob("**/*").filter((p) => fileTask.test(p) && dirs.has(configRoot(p)));
  return [...files, ...tasks];
}

function applies(cmd: Command, cwd: string, workspace: string) {
  const [bin, tool, action] = cmd.argv;
  if (!tool?.startsWith("+")) return false;
  if (bin !== "rustfmt" && !(bin === "cargo" && action === "fmt")) return false;
  const i = cmd.argv.indexOf("--manifest-path");
  const path =
    i >= 0 ? cmd.argv[i + 1] : cmd.argv.find((a) => a.startsWith("--manifest-path="))?.slice(16);
  const root = path ? posix.dirname(posix.join(cmd.cwd, path)) : cmd.cwd;
  return root === cwd || root === workspace;
}

const configuration = Effect.fnUntraced(function* (snapshot: Snapshot, path: string) {
  const entry = snapshot.file(path);
  if (
    !entry ||
    (!fileTask.test(path) && !miseFiles.some((name) => posix.join(configRoot(path), name) === path))
  )
    return;
  const text = yield* contents(snapshot, entry);
  if (text === null) return;
  const graph = new Execution();
  yield* register(graph, path, text);
  if (graph.gaps.length && /(?:cargo|rustfmt)\s+\+\S+/u.test(text) && !graph.commands.size)
    return yield* invalid("Unresolved rustfmt task directory in " + path);
  return graph;
});

type FormatTask = [string, string, string, string[]];
const collectPins = Effect.fnUntraced(function* (
  graph: Execution,
  path: string,
  cwd: string,
  workspace: string,
  pins: Set<string>,
  tasks: FormatTask[],
) {
  for (const [key, commands] of graph.commands) {
    for (const cmd of commands) {
      if (!applies(cmd, cwd, workspace)) continue;
      const pin = cmd.argv[1]?.slice(1);
      if (!pin || !channel.test(pin))
        return yield* invalid("Unresolved rustfmt toolchain in " + path);
      pins.add(pin);
      tasks.push([path, key, cmd.cwd, cmd.argv]);
    }
  }
});
export const formatterSelection = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  cwd: string,
  workspace: string,
) {
  const files = candidates(snapshot, cwd);
  const inputs = files.map((path) => [path, snapshot.file(path)?.hash ?? null]);
  const pins = new Set<string>();
  const tasks: FormatTask[] = [];
  let fallback: string | undefined;
  let configured = false;
  for (const path of files) {
    const graph = yield* configuration(snapshot, path);
    if (!graph) continue;
    if (!configured && graph.tools.has("rust")) {
      configured = true;
      fallback = defaultPin(graph.tools.get("rust"));
    }
    yield* collectPins(graph, path, cwd, workspace, pins, tasks);
  }
  if (pins.size > 1) return yield* invalid("Conflicting rustfmt toolchains for " + cwd);
  const [pin] = pins;
  const selection = fingerprint([cwd, workspace, inputs, tasks]);
  if (pin) return { selection, pin };
  return yield* defaults(snapshot, cwd, files, selection, configured, fallback);
});

const defaults = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  cwd: string,
  files: string[],
  selection: Digest,
  configured: boolean,
  fallback?: string,
) {
  const hasOverride = files.some(
    (path) => /(?:^|\/)rust-toolchain(?:\.toml)?$/u.test(path) && snapshot.file(path),
  );
  if (hasOverride) return { selection };
  if (configured && !channel.test(fallback ?? ""))
    return yield* invalid("Unresolved Rust default for " + cwd);
  return fallback ? { selection, fallback } : { selection };
});
