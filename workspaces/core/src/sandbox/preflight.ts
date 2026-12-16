import { Effect } from "effect";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { temporary } from "./links.ts";
import { isolated, privateBin } from "./env.ts";
import {
  io,
  LaunchFailedError,
  MissingRuntimeError,
  SandboxDeadlineError,
  SandboxTimeoutError,
  unavailable,
} from "./errors.ts";
import { checkAccounting, monitor } from "./limits.ts";
import type { View } from "./model.ts";
import type { Command, Result } from "./model.ts";
import { runProcess } from "./process.ts";
import type { Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

function failed({ code, stderr }: Result) {
  return new LaunchFailedError({
    code,
    stderr: new TextDecoder().decode(stderr.bytes),
    message: "Tool preflight failed (exit " + code + ")",
  });
}

const version = Effect.fnUntraced(function* (view: View, tool: Tool, cmd: Command, args: string[]) {
  const limits = { ...cmd.limits, ms: Math.min(5000, cmd.limits.ms), bytes: 8192 };
  const watch = yield* monitor(view.root, limits);

  const invocation = yield* isolated(view, tool, [...args, "--version"], limits.scratch);
  const result = yield* runProcess(invocation, limits, watch, "launch");
  if (result.code !== 0 || result.stdout.truncated || result.stderr.truncated)
    return yield* failed(result);
  return new TextDecoder().decode(result.stdout.bytes).trim();
});
export const checkNode = Effect.fnUntraced(function* (node: string, pin: string, cmd: Command) {
  const root = yield* temporary();
  const scratch = join(root, "scratch");
  yield* io(() => mkdir(scratch));
  const tool: Tool = { entry: node, argv: [node], binaries: { node }, directories: [] };
  yield* privateBin(root, tool);
  const actual = yield* version({ root, scratch, cwd: scratch }, tool, cmd, [node]);
  if (!Bun.semver.satisfies(actual, pin))
    return yield* new MissingRuntimeError({
      message: "Missing runtime: Node " + pin + " (found " + actual + ")",
    });
}, Effect.scoped);

const probeVersion = Effect.fnUntraced(function* (view: View, tool: Tool, cmd: Command) {
  if (["cargo", "rustfmt", "tsc", "oxfmt", "oxlint", "ruff", "ty"].includes(cmd.argv[0])) {
    const args = [...tool.argv];
    if (cmd.argv[0] === "cargo" && cmd.argv[1] === "clippy") args.push("clippy");
    yield* version(view, tool, cmd, args);
  } else yield* checkAccounting(view.root).pipe(Effect.mapError(preflightError));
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
  const result = yield* runProcess(
    invocation,
    {
      ms: Math.min(3000, cmd.limits.ms),
      bytes: 4096,
    },
    undefined,
    "launch",
  ).pipe(Effect.mapError(preflightError));
  if (result.code === 126 || result.code === 127) return yield* failed(result);
  if (result.code !== 0)
    return yield* unavailable(new TextDecoder().decode(result.stderr.bytes) || "probe failed");
  yield* probeVersion(view, tool, cmd);
  return result;
}, observe("probe"));

function preflightError(error: unknown) {
  return error instanceof SandboxDeadlineError || error instanceof SandboxTimeoutError
    ? error
    : unavailable(error);
}
