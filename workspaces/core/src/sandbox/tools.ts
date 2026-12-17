import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join, relative } from "node:path";
import { Effect } from "effect";
import { AmbiguousToolError, invalid, missing, MissingRuntimeError } from "./errors.ts";
import { inside } from "./links.ts";
import {
  ancestors,
  nearest,
  nodePin,
  packageInfo,
  workspaceRoot,
  type Metadata,
} from "./metadata.ts";
import type { Command } from "./model.ts";
import { rustBinaries } from "./rust.ts";

export type Tool = {
  entry: string;
  resolutions?: Record<string, string>;
  argv: [string, ...string[]];
  binaries: Record<string, string>;
  directories: string[];
  pin?: string;
  local?: string;
};

export function rustTool(name: string) {
  return name === "cargo" || name === "rustfmt";
}

function skipPath(name: string, path: string) {
  return (
    path.includes("/shims/") ||
    ((rustTool(name) || ["node", "bun", "python", "python3"].includes(name)) &&
      path.includes("/node_modules/"))
  );
}

export function search(name: string) {
  return Effect.try({
    try: () => {
      const paths = isAbsolute(name)
        ? [name]
        : (process.env.PATH ?? "")
            .split(delimiter)
            .filter(isAbsolute)
            .map((dir) => join(dir, name));
      for (const path of paths) {
        if (skipPath(name, path) || !existsSync(path)) continue;
        const entry = realpathSync(path);
        if (basename(entry) === "mise" || !statSync(entry).isFile()) continue;
        if (!isAbsolute(name) && !(statSync(entry).mode & 0o111)) continue;
        return { entry, path };
      }
      return;
    },
    catch: invalid,
  });
}

const declared = Effect.fnUntraced(function* (data: Metadata, name: string) {
  const dependency = name === "tsc" ? "typescript" : name;
  const owners: string[] = [];
  for (const [path, text] of data.manifests) {
    if (basename(path) !== "package.json") continue;
    const pkg = yield* packageInfo(text);
    const groups = [
      pkg.devDependencies,
      pkg.dependencies,
      pkg.optionalDependencies,
      pkg.peerDependencies,
    ];
    if (groups.some((group) => group && Object.hasOwn(group, dependency)))
      owners.push(dirname(path));
  }
  return owners;
});

const installations = Effect.fnUntraced(function* (
  data: Metadata,
  owners: string[],
  installed: (dir: string) => boolean,
) {
  const matches = new Set<string>();
  for (const owner of owners) {
    const workspace = yield* workspaceRoot(data, owner);
    const candidates = owners.includes(workspace) ? [workspace, owner] : [owner, workspace];
    const match = yield* Effect.try({ try: () => candidates.find(installed), catch: invalid });
    if (match) matches.add(match);
  }
  return [...matches];
});

const projectTool = Effect.fnUntraced(function* (
  root: string,
  cwd: string,
  name: string,
  data: Metadata,
) {
  if (["node", "bun", "python", "python3"].includes(name)) return;
  const bin = (dir: string) => join(dir, "node_modules/.bin", name);
  const installed = (dir: string) =>
    lstatSync(join(root, bin(dir)), { throwIfNoEntry: false }) !== undefined;
  const local = yield* Effect.try({
    try: () => [...ancestors(cwd)].find(installed),
    catch: invalid,
  });
  if (local) return bin(local);
  if (!["tsc", "oxlint", "oxfmt"].includes(name)) return;
  const owners = yield* declared(data, name);
  const matches = yield* installations(data, owners, installed);
  if (matches.length > 1)
    return yield* new AmbiguousToolError({
      message: "Ambiguous tool " + name + ": " + matches.join(", "),
    });
  const owner = matches[0];
  if (owner) return bin(owner);
  if (owners.length) return yield* missing(name + " in " + owners.join(", "));
  return;
});

export const locate = Effect.fnUntraced(function* (cmd: Command, data: Metadata) {
  const [name, action] = cmd.argv;
  const root = cmd.projectRoot;
  if (!isAbsolute(name) && !validName(name))
    return yield* invalid("Expected an absolute tool or name");
  const rust = rustTool(name);
  const local =
    !rust && root && !isAbsolute(name) ? yield* projectTool(root, cmd.cwd, name, data) : undefined;
  const path = local && root ? join(root, local) : name;
  const owner = local ? dirname(dirname(dirname(local))) : cmd.cwd;
  const pin = yield* nodePinFor(name, data, owner);
  const tools = rust
    ? yield* rustBinaries(name, action, data, cmd.cwd, search, cmd.formatter)
    : undefined;
  const workspace = yield* toolWorkspace(data, owner, name);
  return { name, path, local, tools, pin, workspace };
});

function toolWorkspace(data: Metadata, owner: string, name: string) {
  if (["tsc", "oxfmt", "oxlint"].includes(name)) return workspaceRoot(data, owner);
  const lock = rustTool(name) && nearest(data, owner, ["Cargo.lock"]);
  return Effect.succeed(lock ? dirname(lock.path) : owner);
}

function validName(name: string) {
  return !name.includes("/") && name !== "." && name !== "..";
}

function nodePinFor(name: string, data: Metadata, owner: string) {
  if (["tsc", "oxlint", "oxfmt", "node"].includes(name)) return nodePin(data, owner);
  return Effect.succeed(undefined);
}

export type Location = Effect.Success<ReturnType<typeof locate>>;

const interpreter = Effect.fnUntraced(function* (entry: string, local: string | undefined) {
  const start = yield* Effect.tryPromise({
    try: () => Bun.file(entry).slice(0, 8192).text(),
    catch: invalid,
  });
  if (/^#![^\n]*[ /]bun(?:\s|$)/u.test(start)) return "bun";
  if (/^#![^\n]*[ /]node(?:\s|$)/u.test(start) || /\.[cm]?[jt]s$/u.test(entry)) return "node";
  if (local && /^#![^\n]*sh\b/u.test(start) && /\bnode\b/u.test(start)) return "wrapper";
  return;
});

function modules(entry: string) {
  const at = entry.indexOf("/node_modules/");
  return at < 0 ? [] : [entry.slice(0, at) + "/node_modules"];
}

const scriptTool = Effect.fnUntraced(function* (entry: string, location: Location) {
  const { local, pin } = location;
  const tool: Tool = { entry, argv: [entry], directories: [], binaries: {} };
  if (local) tool.local = local;
  const script = yield* interpreter(entry, local);
  if (!script) return tool;
  const runtime = script === "bun" ? "bun" : "node";
  const binary = yield* search(runtime);
  if (!binary) return yield* new MissingRuntimeError({ message: "Missing runtime: " + runtime });
  tool.binaries[runtime] = binary.entry;
  tool.resolutions = { [binary.path]: binary.entry };
  if (pin && runtime === "node") tool.pin = pin;
  if (script === "node") tool.argv = [binary.entry, entry];
  if (script === "bun") tool.argv = [binary.entry, "--no-install", "--no-env-file", entry];
  if (!local) tool.directories = modules(entry);
  return tool;
});

export const resolveTool = Effect.fn("tenet.sandbox.resolve")(function* (
  location: Location,
  root?: string,
) {
  const { name, path, local, tools } = location;
  if (tools) {
    const entry = tools.binaries[name];
    if (!entry) return yield* missing(name);
    return { entry, argv: [entry], ...tools } satisfies Tool;
  }
  const binary = yield* search(path);
  if (!binary || basename(binary.entry) === "rustup") return yield* missing(path);
  if (
    local &&
    root &&
    (!inside(root, binary.entry) ||
      !relative(root, binary.entry).split("/").includes("node_modules"))
  ) {
    return yield* invalid("Invalid project tool: " + path);
  }
  const tool = yield* scriptTool(binary.entry, location);
  return { ...tool, resolutions: { ...tool.resolutions, [binary.path]: binary.entry } };
});
