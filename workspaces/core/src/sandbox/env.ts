import { existsSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { io, unavailable } from "./errors.ts";
import type { Invocation } from "./model.ts";
import type { View } from "./model.ts";
import type { Tool } from "./tools.ts";

export const launcher = new Map([
  ["darwin", "/usr/bin/sandbox-exec"],
  ["linux", "/usr/bin/bwrap"],
]).get(process.platform);

export function environment(scratch: string, bin: string) {
  return {
    PATH: bin + ":/usr/bin:/bin",
    HOME: scratch,
    TMPDIR: scratch,
    LANG: "C",
    TZ: "UTC",
    CARGO_HOME: join(scratch, "cargo"),
    CARGO_TARGET_DIR: join(scratch, "target"),
    CARGO_NET_OFFLINE: "true",
    CARGO_INCREMENTAL: "0",
  };
}

export const privateBin = Effect.fnUntraced(function* (root: string, tool: Tool) {
  const bin = join(root, "bin");
  yield* io(() => mkdir(bin));
  for (const [name, path] of Object.entries(tool.binaries))
    yield* io(() => symlink(path, join(bin, name)));
  return bin;
});

function macos(root: string, directories: string[], files: string[]) {
  const reads = directories.map((path) => `(subpath ${JSON.stringify(path)})`);
  for (const path of files) reads.push(`(literal ${JSON.stringify(path)})`);
  const profile = [
    "(version 1)",
    "(deny default)",
    "(allow process-fork process-exec)",
    "(allow signal (target same-sandbox))",
    "(allow process-info* (target same-sandbox))",
    "(allow sysctl-read)",
    "(allow mach-lookup)",
    "(allow file-read*)",
    "(allow file-map-executable)",
    '(deny file-read-data (subpath "/Users") (subpath "/home") (subpath "/private/var/root") (subpath "/private/etc/ssh") (subpath "/private/var/tmp") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
    `(allow file-read-data (subpath ${JSON.stringify(root)}) ${reads.join(" ")})`,
    `(allow file-write* (subpath ${JSON.stringify(root)}) (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty"))`,
    "(deny network*)",
  ].join("\n");
  return ["-p", profile];
}

function linux({ root, cwd, scratch }: View, directories: string[], files: string[]) {
  const args = [
    "--unshare-all",
    "--die-with-parent",
    "--cap-drop",
    "ALL",
    "--proc",
    "/proc",
    "--dev",
    "/dev",
  ];
  const system = ["/usr", "/bin", "/lib", "/lib64", "/etc/alternatives", "/etc/ld.so.cache"].filter(
    existsSync,
  );
  const mounted: string[] = [];
  for (const path of [...system, ...directories.toSorted(), ...files]) {
    if (mounted.some((dir) => path === dir || path.startsWith(dir + "/"))) continue;
    args.push("--ro-bind", path, path);
    mounted.push(path);
  }
  const bin = join(root, "bin");
  args.push("--ro-bind", bin, bin, "--bind", scratch, scratch, "--chdir", cwd, "--");
  return args;
}

export const isolated = Effect.fnUntraced(function* (
  dirs: View,
  tool: Tool,
  argv: readonly string[],
  scratch: number,
) {
  if (!launcher) return yield* unavailable("Isolation requires macOS or Linux");
  const files = Object.values(tool.binaries);
  if (!tool.local) files.push(tool.entry);
  const prefix =
    process.platform === "darwin"
      ? macos(dirs.scratch, [...tool.directories, join(dirs.root, "bin")], files)
      : linux(dirs, tool.directories, files);
  const blocks = Math.floor(scratch / 512);
  const env: Record<string, string> = environment(dirs.scratch, join(dirs.root, "bin"));
  if (tool.binaries.cc && process.platform === "darwin")
    env.SDKROOT = "/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk";
  const script = 'ulimit -c 0 && ulimit -f "$1" && shift && exec "$@"';
  return {
    argv: [launcher, ...prefix, "/bin/sh", "-c", script, "tenet", String(blocks), ...argv],
    cwd: dirs.cwd,
    env,
  } satisfies Invocation;
});
