import { existsSync, lstatSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { Effect } from "effect";
import { invalid, unavailable } from "./errors.ts";
import type { Command } from "./model.ts";
import { inside } from "./materialize.ts";

export type Tool = {
  entry: string;
  argv: [string, ...string[]];
  directories: string[];
  manifests: string[];
};

const executable = Effect.fnUntraced(function* (path: string) {
  const entry = yield* Effect.tryPromise({ try: () => realpath(path), catch: unavailable });
  if (path.includes("/shims/") || basename(entry) === "mise") return;
  const info = yield* Effect.tryPromise({ try: () => stat(entry), catch: unavailable });
  if (!info.isFile()) return yield* invalid(`Invalid tool: ${entry}`);
  return entry;
});

const search = Effect.fnUntraced(function* (name: string) {
  if (isAbsolute(name)) return existsSync(name) ? yield* executable(name) : undefined;
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const path = yield* Effect.try({ try: () => Bun.which(name, { PATH: dir }), catch: invalid });
    if (!path) continue;
    const entry = yield* executable(path);
    if (entry) return entry;
  }
  return undefined;
});

const local = Effect.fnUntraced(function* (name: string, root: string, cwd: string) {
  let current = join(root, cwd);
  while (current === root || inside(root, current)) {
    const modules = join(current, "node_modules");
    const path = join(modules, ".bin", name);
    if (existsSync(path)) {
      const entry = yield* executable(path);
      const directory = yield* Effect.tryPromise({ try: () => realpath(modules), catch: invalid });
      if (!entry || !inside(root, directory) || !inside(root, entry)) {
        return yield* invalid(`Invalid project tool: ${path}`);
      }
      return { entry, directory };
    }
    if (current === root) break;
    current = dirname(current);
  }
  return undefined;
});

const javascript = Effect.fnUntraced(function* (entry: string) {
  if (/\.[cm]?[jt]s$/u.test(entry)) return true;
  const prefix = yield* Effect.tryPromise({
    try: () => Bun.file(entry).slice(0, 256).text(),
    catch: unavailable,
  });
  return /^#![^\n]*[ /](?:node|bun)(?:\s|$)/u.test(prefix);
});

const runtime = Effect.fnUntraced(function* () {
  // A compiled Tenet binary is its own process.execPath.
  if (basename(process.execPath) === "bun") {
    return yield* Effect.tryPromise({ try: () => realpath(process.execPath), catch: unavailable });
  }
  const path = (yield* search("bun")) ?? (yield* search("node"));
  if (!path) return yield* unavailable("Missing tool: JavaScript runtime");
  return path;
});

function packageDirectory(entry: string, root: string | undefined) {
  let dir = dirname(entry);
  while (dirname(dir) !== dir) {
    if (existsSync(join(dir, "package.json"))) return dir;
    if (dir === root || basename(dir) === "node_modules") break;
    dir = dirname(dir);
  }
  return undefined;
}

const manifests = Effect.fnUntraced(function* (cmd: Command, pkg: string | undefined) {
  const paths = new Set<string>();
  if (cmd.projectRoot) {
    paths.add(join(cmd.projectRoot, "package.json"));
    paths.add(join(cmd.projectRoot, "bun.lock"));
  }
  if (pkg) paths.add(join(pkg, "package.json"));
  for (const link of cmd.readOnlyLinks ?? []) paths.add(join(link.target, "package.json"));
  const files = [];
  for (const path of paths) {
    const info = yield* Effect.try({
      try: () => lstatSync(path, { throwIfNoEntry: false }),
      catch: invalid,
    });
    if (!info) continue;
    if (!info.isFile()) return yield* invalid(`Invalid package metadata: ${path}`);
    files.push(path);
  }
  return files;
});

const locate = Effect.fnUntraced(function* (cmd: Command) {
  const name = cmd.argv[0];
  if (name.includes("/") && !isAbsolute(name))
    return yield* invalid("Expected an absolute tool or name");
  if (cmd.projectRoot && !isAbsolute(name)) {
    const project = yield* local(name, cmd.projectRoot, cmd.cwd);
    if (project) return project;
  }
  const entry = yield* search(name);
  if (!entry) return yield* unavailable(`Missing tool: ${name}`);
  return { entry, directory: undefined };
});

function enclosingNodeModules(entry: string, root: string | undefined) {
  let dir = dirname(entry);
  let found: string | undefined;
  while (dirname(dir) !== dir) {
    if (basename(dir) === "node_modules") found = dir;
    if (dir === root) break;
    dir = dirname(dir);
  }
  return found;
}

function toolchainPrefix(entry: string, root: string | undefined) {
  const bin = dirname(entry);
  if (basename(bin) !== "bin") return undefined;
  const prefix = dirname(bin);
  const blocked = new Set([root, homedir(), "/", "/usr", "/usr/local"]);
  if (blocked.has(prefix) || !existsSync(join(prefix, "lib"))) return undefined;
  return prefix;
}

function addReadDirectories(
  directories: Set<string>,
  entry: string,
  directory: string | undefined,
  pkg: string | undefined,
  root: string | undefined,
  script: boolean,
) {
  if (!script) {
    const prefix = toolchainPrefix(entry, root);
    if (prefix) directories.add(prefix);
    return;
  }
  // Bun installs platform bindings alongside the wrapper in node_modules.
  if (directory) directories.add(directory);
  const dir = enclosingNodeModules(entry, root) ?? pkg ?? dirname(entry);
  if (dir !== root && ![...directories].some((path) => inside(path, entry))) directories.add(dir);
}

export const resolveTool = Effect.fnUntraced(function* (cmd: Command) {
  const { entry, directory } = yield* locate(cmd);
  const pkg = packageDirectory(entry, cmd.projectRoot);
  const directories = new Set(cmd.readOnlyLinks?.map(({ target }) => target));
  const script = yield* javascript(entry);
  const argv: Tool["argv"] = [script ? yield* runtime() : entry];
  if (script) {
    if (basename(argv[0]) === "bun") argv.push("--no-install", "--no-env-file");
    argv.push(entry);
  }
  addReadDirectories(directories, entry, directory, pkg, cmd.projectRoot, script);
  argv.push(...cmd.argv.slice(1));
  return { entry, argv, directories: [...directories], manifests: yield* manifests(cmd, pkg) };
});
