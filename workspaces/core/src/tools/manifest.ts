import { Effect } from "effect";
import { fingerprint, type Snapshot } from "../snapshot/index.ts";
import type { Subject, Tool } from "../contracts/index.ts";
import {
  Result,
  validateManifest,
  SandboxDeadlineError,
  SandboxTimeoutError,
  type SandboxError,
  type SandboxService,
  type Command,
  type Limits,
  type Prepared,
  type Capture,
} from "../sandbox/index.ts";
import { artifact, decodeStream } from "./artifacts.ts";
import { header } from "./key.ts";
import { declaredOutput } from "./declared.ts";
import { nativeOutput, type NativeInvocation } from "./native.ts";
import type { ProbeStore } from "./types.ts";
import { invalid, validate } from "./errors.ts";
import type { Outcome, Evidence } from "./receipt.ts";

export function gap(
  reason: string,
  disposition: NonNullable<Outcome["disposition"]> = "invalid",
): Outcome {
  return {
    disposition,
    diagnostics: [],
    covered: [],
    gaps: [reason],
    exit: null,
    stdout: null,
    stderr: null,
  };
}

const describe = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  paths: readonly string[],
  compiler: boolean,
) {
  const entries = [];
  for (const path of paths) {
    const entry = snapshot.file(path);
    if (!entry) return yield* invalid("Missing mounted file " + path);
    entries.push({ path, entry });
  }
  const files = yield* validateManifest(snapshot, entries);
  const generated = compiler ? snapshot.manifest.members.filter((m) => m.lane === "generated") : [];
  const inputs = fingerprint(["mounts/2", files, generated]);
  const config = fingerprint([
    "configuration/2",
    files.filter((f) => /\.(?:json[c5]?|toml|lock|yaml)$/u.test(f.path)),
  ]);
  return { files, inputs, config };
});

const manifests = new WeakMap<Snapshot, WeakMap<readonly string[], ReturnType<typeof describe>>>();
const manifest = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  paths: readonly string[],
  compiler: boolean,
) {
  if (!compiler || !Object.isFrozen(paths)) return yield* describe(snapshot, paths, compiler);
  const index = manifests.getOrInsertComputed(snapshot, () => new WeakMap());
  const task = index.get(paths) ?? (yield* Effect.cached(describe(snapshot, paths, true)));
  return yield* index.getOrInsert(paths, task);
});

export const prepare = Effect.fn("tenet.tools.prepare")(function* (
  sandbox: SandboxService["Service"],
  projectRoot: string,
  tool: Tool | "declared",
  inv: NativeInvocation,
  limits: Limits,
) {
  const { snapshot, cwd, argv, checker, projection } = inv;
  const full = yield* manifest(snapshot, inv.files, tool === "tsc");
  const candidate = projection ? yield* manifest(snapshot, projection.files, true) : null;
  const command: Command = {
    projectRoot,
    cwd,
    argv,
    files: full.files,
    limits,
    ...(inv.formatter && { formatter: inv.formatter }),
  };
  const choice =
    candidate && projection ? { files: candidate.files, external: projection.external } : undefined;
  const prepared = yield* sandbox.prepare(snapshot, command, choice);
  const { inputs, config, files } = prepared.projected && candidate ? candidate : full;
  return {
    prepared,
    header: header(tool, inputs, limits, {
      command: { ...command, files },
      prepared,
      checker,
      config: inv.formatter ? fingerprint([config, inv.formatter.selection]) : config,
    }),
    inv: prepared.projected && projection ? { ...inv, files: projection.files } : inv,
    tool,
  };
});
type Execution = Effect.Success<ReturnType<typeof prepare>>;
type Output = Effect.Success<ReturnType<typeof execute>>;

export function unavailable(error: { _tag: string; message: string }) {
  const reason = failureReason(error);
  switch (error._tag) {
    case "SandboxDeadlineError":
    case "SandboxTimeoutError":
      return gap(reason, "interrupted");
    case "MissingToolError":
    case "MissingRuntimeError":
    case "SandboxUnavailableError":
      return gap(reason, "missing-prerequisite");
    default:
      return gap(reason);
  }
}
export function failureReason(error: { _tag: string; message: string }) {
  if (error instanceof SandboxDeadlineError) return error.message;
  return error._tag + " " + error.message;
}
function bounded(c: Capture, cap: number) {
  return c.bytes.length === Math.min(c.total, cap) && c.truncated === c.total > cap;
}

function interrupted(error: SandboxError) {
  if (error instanceof SandboxTimeoutError && error.commandOutput !== false)
    return {
      stdout: error.stdout,
      stderr: error.stderr,
      timeout: error.timeout ? error.message : "Tool timed out",
    };
  if (error instanceof SandboxDeadlineError && error.output)
    return { ...error.output, timeout: error.message };
  return;
}

const execute = Effect.fnUntraced(function* (prepared: Prepared, cap: number) {
  const result = yield* Effect.result(prepared.run());
  if (result._tag === "Failure") {
    const captured = interrupted(result.failure);
    if (!captured) return yield* result.failure;
    if (!bounded(captured.stdout, cap) || !bounded(captured.stderr, cap))
      return yield* invalid("Invalid timeout capture");
    return { ...captured, code: null };
  }
  const output = yield* validate(Result, result.success);
  if (!bounded(output.stdout, cap) || !bounded(output.stderr, cap))
    return yield* invalid("Invalid capture");
  return output;
});

const parse = Effect.fnUntraced(function* (
  exec: Execution,
  subjects: readonly Subject[],
  out: Output,
  gaps: string[],
) {
  const { tool, inv } = exec;
  const { code } = out;
  if (code === 126 || code === 127) return gap("Tool launch failed with exit " + code);
  const stdout = yield* decodeStream(out.stdout, gaps),
    stderr = yield* decodeStream(out.stderr, gaps);
  if (code === null) {
    if (tool === "declared") return gap(out.timeout);
    return nativeOutput(tool, inv, subjects, { code, stdout, stderr, timeout: out.timeout });
  }
  const output = { code, stdout, stderr };
  if (tool !== "declared") return nativeOutput(tool, inv, subjects, output);
  if (gaps.length) return gap("Incomplete checker output");
  return yield* declaredOutput(inv, subjects, output);
});

export const launch = Effect.fn("tenet.tools.launch")(function* (
  exec: Execution,
  subjects: readonly Subject[],
  store: ProbeStore,
  limits: Limits,
) {
  const result = yield* Effect.result(execute(exec.prepared, limits.bytes));
  if (result._tag === "Failure") return unavailable(result.failure);
  const out = result.success;
  const stdout = yield* artifact(store, out.stdout);
  const stderr = yield* artifact(store, out.stderr);
  const gaps: string[] = [];
  const evidence: Evidence = yield* parse(exec, subjects, out, gaps).pipe(
    Effect.catch((e) => Effect.succeed(gap(e.message))),
  );
  const incomplete = gaps.length || evidence.gaps.length;
  const disposition: NonNullable<Outcome["disposition"]> =
    out.code === null ? "interrupted" : incomplete ? "invalid" : "complete";
  return {
    ...evidence,
    disposition,
    covered: gaps.length ? [] : evidence.covered,
    gaps: [...new Set([...gaps, ...evidence.gaps])],
    exit: out.code,
    stdout,
    stderr,
  };
});
