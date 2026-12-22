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
import { checkAccounting, monitor, type processSamples } from "./limits.ts";
import type { Command, Limits, Result, View } from "./model.ts";
import { type ProcessError, runProcess } from "./process.ts";
import type { Tool } from "./tools.ts";
import { observe } from "./tracing.ts";

function failed({ code, stderr }: Result) {
  return new LaunchFailedError({
    code,
    stderr: new TextDecoder().decode(stderr.bytes),
    message: "Tool preflight failed (exit " + code + ")",
  });
}

type Samples = ReturnType<typeof processSamples>;
const access = 'test -x "$1" && test -r "$2" || exit 126';
// The marker distinguishes a tool exit from a failure to enter isolation.
const marker = ".";
const launch = access + "; shift 2; printf " + marker + ' && exec "$@"';
const versioned = new Set(["cargo", "rustfmt", "tsc", "oxfmt", "oxlint", "ruff", "ty"]);

function launchError(error: ProcessError) {
  if (error._tag === "SandboxExecError" && error.cause instanceof Error && "syscall" in error.cause)
    return unavailable(error);
  return error;
}

type VersionProbe = {
  view: View;
  tool: Tool;
  budget: Limits;
  samples: Samples;
  clippy?: boolean;
};
const version = Effect.fnUntraced(function* ({
  view,
  tool,
  budget,
  samples,
  clippy = false,
}: VersionProbe) {
  const limits = { ...budget, ms: Math.min(5000, budget.ms), bytes: 8192 };
  const watch = yield* monitor(view.root, limits, samples).pipe(Effect.mapError(launchError));
  const argv = ["/bin/sh", "-c", launch, "probe", tool.argv[0], tool.entry, ...tool.argv];
  if (clippy) argv.push("clippy");
  argv.push("--version");
  const invocation = yield* isolated(view, tool, argv, limits.scratch);
  const capture = { ...limits, stdoutBytes: limits.bytes + marker.length };
  const result = yield* runProcess(invocation, capture, watch, "launch").pipe(
    Effect.mapError(launchError),
  );
  if (result.code === 126 || result.code === 127) return yield* failed(result);
  if (result.stdout.bytes[0] !== marker.charCodeAt(0))
    return yield* unavailable(new TextDecoder().decode(result.stderr.bytes) || "probe failed");
  if (result.code !== 0 || result.stdout.truncated || result.stderr.truncated)
    return yield* failed(result);
  return result;
});

export const checkNode = Effect.fnUntraced(function* (
  node: string,
  pin: string,
  cmd: Command,
  samples: Samples,
) {
  const root = yield* temporary();
  const scratch = join(root, "scratch");
  yield* io(() => mkdir(scratch));
  const tool: Tool = { entry: node, argv: [node], binaries: { node }, directories: [] };
  yield* privateBin(root, tool);
  const result = yield* version({
    view: { root, scratch, cwd: scratch },
    tool,
    budget: cmd.limits,
    samples,
  });
  const actual = new TextDecoder().decode(result.stdout.bytes.subarray(marker.length)).trim();
  if (!Bun.semver.satisfies(actual, pin))
    return yield* new MissingRuntimeError({
      message: "Missing runtime: Node " + pin + " (found " + actual + ")",
    });
}, Effect.scoped);

export const probe = Effect.fn("tenet.sandbox.probe")(function* (
  view: View,
  tool: Tool,
  cmd: Command,
  samples: Samples,
) {
  const [name, action] = cmd.argv;
  if (versioned.has(name))
    return yield* version({
      view,
      tool,
      budget: cmd.limits,
      samples,
      clippy: name === "cargo" && action === "clippy",
    });
  const argv = ["/bin/sh", "-c", access, "probe", tool.argv[0], tool.entry];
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
  yield* checkAccounting(view.root, samples).pipe(Effect.mapError(preflightError));
  return result;
}, observe("probe"));

function preflightError(error: unknown) {
  return error instanceof SandboxDeadlineError || error instanceof SandboxTimeoutError
    ? error
    : unavailable(error);
}
