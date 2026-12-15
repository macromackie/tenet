import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { Effect } from "effect";
import { unavailable } from "./errors.ts";
import type { Invocation } from "./model.ts";
import type { View } from "./materialize.ts";
import type { Tool } from "./tools.ts";

export function environment(scratch: string, tool: string) {
  return {
    PATH: `${dirname(tool)}:/usr/bin:/bin`,
    HOME: scratch,
    TMPDIR: scratch,
    LANG: "C",
    TZ: "UTC",
  };
}

function macos(root: string, tool: Tool): [string, ...string[]] {
  const writable = JSON.stringify(root);
  const reads = [root, ...tool.directories].map((dir) => `(subpath ${JSON.stringify(dir)})`);
  for (const file of new Set([tool.entry, tool.argv[0]])) {
    reads.push(`(literal ${JSON.stringify(file)})`);
  }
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
    '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
    `(allow file-read-data ${reads.join(" ")})`,
    `(allow file-write* (subpath ${writable}) (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty"))`,
    "(deny network*)",
  ].join("\n");
  return ["/usr/bin/sandbox-exec", "-p", profile];
}

function linux({ root, cwd }: View, tool: Tool): [string, ...string[]] {
  const args: [string, ...string[]] = [
    "/usr/bin/bwrap",
    "--unshare-all",
    "--die-with-parent",
    "--cap-drop",
    "ALL",
    "--proc",
    "/proc",
    "--dev",
    "/dev",
  ];
  const system = ["/usr", "/bin", "/lib", "/lib64", "/etc/ld.so.cache"];
  for (const path of system) {
    if (existsSync(path)) args.push("--ro-bind", path, path);
  }
  const mounted = [...system];
  for (const path of [...tool.directories.toSorted(), tool.entry, tool.argv[0]]) {
    if (mounted.some((dir) => path === dir || path.startsWith(dir + "/"))) continue;
    args.push("--ro-bind", path, path);
    mounted.push(path);
  }
  args.push("--bind", root, root, "--chdir", cwd, "--");
  return args;
}

export const isolated = Effect.fnUntraced(function* (
  dirs: View,
  tool: Tool,
  argv: readonly string[],
  scratch: number,
) {
  const { root, cwd } = dirs;
  let prefix: [string, ...string[]];
  if (process.platform === "darwin") prefix = macos(root, tool);
  else if (process.platform === "linux") prefix = linux(dirs, tool);
  else return yield* unavailable("Isolation requires macOS or Linux");
  const blocks = Math.floor(scratch / 512);
  const script = 'ulimit -c 0 && ulimit -f "$1" && shift && exec "$@"';
  return {
    argv: [...prefix, "/bin/sh", "-c", script, "tenet", String(blocks), ...argv],
    cwd,
    env: environment(dirs.scratch, tool.argv[0]),
  } satisfies Invocation;
});
