import { expect } from "bun:test";
import {
  copyFileSync,
  symlinkSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Exit } from "../../src/cli/index.ts";

export const binary = join(import.meta.dir, "../../bin/tenet");

function checkAncestors(directory: string) {
  for (let path = realpathSync(directory); ; path = dirname(path)) {
    for (const name of [".git", "node_modules"]) {
      expect(lstatSync(join(path, name), { throwIfNoEntry: false }), path).toBeUndefined();
    }
    if (path === dirname(path)) return;
  }
}

type Launch = { argv: string[]; cwd: string; timeout: number; env?: NodeJS.ProcessEnv };
function run({ argv, ...options }: Launch) {
  return Bun.spawnSync(argv, options);
}
function gitExecutable() {
  if (process.platform !== "darwin") return "/usr/bin/git";
  // The Apple shim tries to rebuild xcrun's cache on every launch inside the sandbox.
  const git = run({
    argv: ["/usr/bin/xcrun", "-f", "git"],
    cwd: "/",
    timeout: 5000,
    env: { PATH: "/usr/bin" },
  });
  expect(git.exitCode, git.stderr.toString()).toBe(0);
  const path = realpathSync(git.stdout.toString().trim());
  expect(path).toMatch(/^\/(Applications|Library)\/.+\/usr\/bin\/git$/u);
  return path;
}

export function install(root: string) {
  checkAncestors(root);
  const executable = join(root, "tenet");
  copyFileSync(binary, executable);
  for (const name of ["home", "tmp", "git-only"]) mkdirSync(join(root, name));
  symlinkSync(gitExecutable(), join(root, "git-only", "git"));
  return executable;
}

function sandbox(root: string, cwd: string) {
  if (process.platform === "darwin") {
    const resolved = realpathSync(root);
    const profile = [
      "(version 1)",
      "(deny default)",
      "(allow process-exec process-fork sysctl-read mach-lookup file-map-executable)",
      "(allow signal (target same-sandbox))",
      "(allow process-info* (target same-sandbox))",
      "(allow file-read*)",
      '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
      `(allow file-read-data file-write* (subpath ${JSON.stringify(resolved)}))`,
      '(allow file-write* (literal "/dev/null") (literal "/dev/zero"))',
      "(deny network*)",
    ].join("\n");
    return ["/usr/bin/sandbox-exec", "-p", profile];
  }
  const system = ["/lib", "/lib64", "/usr/lib", "/usr/bin/env", "/usr/bin/git", "/etc/ld.so.cache"];
  const binds = system.filter(existsSync).flatMap((p) => ["--ro-bind", p, p]);
  const head = "/usr/bin/bwrap --unshare-all --die-with-parent --proc /proc --dev /dev".split(" ");
  return [...head, ...binds, "--bind", root, root, "--chdir", cwd, "--"];
}

export function project(
  executable: string,
  launch: "isolated" | "direct" | "probe" = "isolated",
  extraEnv: Record<string, string> = {},
) {
  const root = dirname(executable);
  const cwd = mkdtempSync(join(root, "repo-"));
  checkAncestors(cwd);
  const env = [
    `/usr/bin/env`,
    `-i`,
    `HOME=${join(root, "home")}`,
    `TMPDIR=${join(root, "tmp")}`,
    `PATH=${join(root, "git-only")}`,
    `LANG=C`,
    `TZ=UTC`,
    ...(launch === "probe" ? ["TENET_RELEASE_PROBE=1"] : []),
    ...Object.entries(extraEnv).map(([k, v]) => `${k}=${v}`),
  ];
  const prefix =
    launch !== "direct" && process.env.TENET_RELEASE_SANDBOX === "1" ? sandbox(root, cwd) : [];
  const command = [...prefix, ...env, executable];
  function execute(expected: Exit, ...args: string[]) {
    const argv = [...command, ...args];
    const start = performance.now();
    const limit = process.platform === "darwin" && process.arch === "x64" ? 180_000 : 90_000;
    const child = run({ argv, cwd, timeout: process.env.CI ? limit : 30_000 });
    const ms = performance.now() - start;
    const stderr = child.stderr.toString();
    expect(
      child.exitCode,
      args.join(" ") + "\n" + stderr + child.stdout.toString().slice(0, 200),
    ).toBe(expected);
    return { stdout: child.stdout.toString(), stderr, ms };
  }
  function write(path: string, contents: string) {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
  return { cwd, command, run: execute, write };
}

export type Project = ReturnType<typeof project>;

export function manifest(root: string, omitHistory = false) {
  const files = new Map<string, string>();
  function scan(path: string) {
    const file = join(root, path);
    const stat = lstatSync(file, { bigint: true });
    const hash = stat.isFile() ? Bun.SHA256.hash(readFileSync(file), "hex") : "";
    files.set(path, [stat.ino, stat.mode, stat.ctimeNs, hash].join("/"));
    if (stat.isDirectory()) {
      for (const name of readdirSync(file)) scan(join(path, name));
    }
  }
  for (const name of readdirSync(root)) {
    if (omitHistory && name === ".tenet") continue;
    scan(name);
  }
  return files;
}
