import { Effect } from "effect";
import { isolated } from "./env.ts";
import { LaunchFailedError, MissingRuntimeError, unavailable } from "./errors.ts";
import { checkAccounting, monitor } from "./limits.ts";
import type { View } from "./materialize.ts";
import type { Command, Result } from "./model.ts";
import { runProcess } from "./process.ts";
import type { Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

function failed({ code, stderr }: Result) {
  return new LaunchFailedError({
    code,
    stderr,
    message: "Tool preflight failed (exit " + code + ")",
  });
}

const probeVersion = Effect.fnUntraced(function* (view: View, tool: Tool, cmd: Command) {
  const limits = { ...cmd.limits, ms: Math.min(5000, cmd.limits.ms), bytes: 8192 };
  const watch = yield* monitor(view.root, limits);
  const version = Effect.fnUntraced(function* (args: string[]) {
    const invocation = yield* isolated(view, tool, [...args, "--version"], limits.scratch);
    const result = yield* runProcess(invocation, limits, watch);
    if (result.code !== 0 || result.truncated) return yield* failed(result);
    return result.stdout.trim();
  });
  if (tool.pin && tool.binaries.node) {
    const actual = yield* version([tool.binaries.node]);
    if (!Bun.semver.satisfies(actual, tool.pin))
      return yield* new MissingRuntimeError({
        message: "Missing runtime: Node " + tool.pin + " (found " + actual + ")",
      });
  }
  if (["cargo", "rustfmt", "tsc", "oxfmt", "oxlint", "ruff", "ty"].includes(cmd.argv[0])) {
    const args = [...tool.argv];
    if (cmd.argv[0] === "cargo" && cmd.argv[1] === "clippy") args.push("clippy");
    yield* version(args);
  }
});

export const probe = Effect.fn("tenet.sandbox.probe")(function* (
  view: View,
  tool: Tool,
  cmd: Command,
) {
  const argv = [
    "/bin/sh",
    "-c",
    'test -x "$1" && test -r "$2" || exit 126',
    "probe",
    tool.argv[0],
    tool.entry,
  ];
  const invocation = yield* isolated(view, tool, argv, cmd.limits.scratch);
  const result = yield* runProcess(invocation, { ms: 3000, bytes: 4096 }).pipe(
    Effect.mapError(unavailable),
  );
  if (result.code === 126 || result.code === 127) return yield* failed(result);
  if (result.code !== 0) return yield* unavailable(result.stderr || "probe failed");
  yield* checkAccounting(view.root).pipe(Effect.mapError(unavailable));
  yield* probeVersion(view, tool, cmd);
  return result;
}, observe("probe"));
