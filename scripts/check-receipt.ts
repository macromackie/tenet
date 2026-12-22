import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { Data, Effect, FileSystem, Schema } from "effect";
import { Digest, fingerprint } from "../workspaces/core/src/snapshot/index.ts";

const members = Schema.Array(Schema.String);
const runner = {
  os: process.platform,
  arch: process.arch,
  bun: Bun.version,
  revision: Bun.revision,
  tier: process.env.GITHUB_ACTIONS === "true" ? "ci" : "local",
};
const evidence = Schema.Struct({
  tree: Digest,
  plan: Digest,
  profile: Schema.String,
  guarantee: Schema.String,
  inputs: Digest,
  selected: members,
  completed: members,
  outcome: Schema.Literals(["passed", "failed", "reused"]),
  durationMs: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type ExecutionReceipt = typeof evidence.Type;
type Obligation = Omit<ExecutionReceipt, "outcome" | "durationMs" | "completed">;
const receipt = Schema.Struct({ ...evidence.fields, original: Schema.optionalKey(evidence) });
type Receipt = typeof receipt.Type;
export class VerificationError extends Data.TaggedError("VerificationError")<{ message: string }> {}

export function obligations(options: {
  tree: Digest;
  profile: string;
  steps: readonly {
    id: string;
    selected: readonly string[];
    argv: readonly string[];
    job: string;
  }[];
}) {
  const { tree, profile, steps } = options;
  const plan = fingerprint([profile, JSON.stringify(steps)]);
  const host = [
    runner,
    process.env.TENET_RELEASE_SANDBOX ?? "",
    process.env.TENET_RELEASE_REQUIRE_OS_SANDBOX ?? "",
  ];
  return steps.map(({ id, selected, argv, job }) => ({
    tree,
    plan,
    profile,
    guarantee: id,
    selected,
    inputs: fingerprint([tree, plan, job, id, [...argv], host]),
  }));
}

function matches(expected: Obligation, actual: ExecutionReceipt) {
  return (
    actual.tree === expected.tree &&
    actual.plan === expected.plan &&
    actual.profile === expected.profile &&
    actual.inputs === expected.inputs &&
    actual.guarantee === expected.guarantee &&
    isDeepStrictEqual(actual.selected, expected.selected) &&
    isDeepStrictEqual(actual.completed, expected.selected)
  );
}

function verifyReuse(expected: Obligation, prior?: ExecutionReceipt) {
  if (prior?.outcome !== "passed" || !matches(expected, prior))
    throw new Error("Unverified reuse of " + expected.guarantee);
}

export function reconcile(plan: readonly Obligation[], receipts: readonly Receipt[]) {
  const pending = new Map(plan.map((step) => [step.guarantee, step]));
  if (!pending.size || pending.size !== plan.length) throw new Error("Empty or duplicate plan");
  for (const actual of receipts) {
    const id = actual.guarantee;
    const expected = pending.get(id);
    if (!expected) throw new Error("Duplicate or unexpected guarantee " + id);
    if (actual.outcome === "failed" || !matches(expected, actual))
      throw new Error("Failed, stale or incomplete guarantee " + id);
    if (actual.outcome === "reused") verifyReuse(expected, actual.original);
    pending.delete(id);
  }
  if (pending.size) throw new Error("Missing guarantees: " + [...pending.keys()].join(", "));
}

const passed = Schema.Struct({
  "@file": Schema.String,
  "@tests": Schema.String.check(Schema.isPattern(/^[1-9]\d*$/u)),
  "@skipped": Schema.Literal("0"),
  "@failures": Schema.Literal("0"),
  "@time": Schema.optionalKey(Schema.String),
});
const junit = Schema.Struct({
  testsuites: Schema.Struct({
    "@skipped": Schema.Literal("0"),
    "@failures": Schema.Literal("0"),
    testsuite: Schema.Union([passed, Schema.Array(passed)]),
  }),
});

export function decodeJUnit(xml: string) {
  const { testsuites } = Schema.decodeUnknownSync(junit)(Bun.XML.parse(xml));
  const suites = testsuites.testsuite;
  const completed: string[] = [];
  const timings: Record<string, number> = {};
  for (const item of "@file" in suites ? [suites] : suites) {
    const file = item["@file"];
    completed.push(file);
    const seconds = Number(item["@time"]);
    if (Number.isFinite(seconds) && seconds > 0) timings[file] = Math.round(seconds * 1000);
  }
  return { completed: completed.sort(), timings };
}

const timingsSchema = Schema.Struct({
  version: Schema.Literal(1),
  files: Schema.Record(Schema.String, Schema.Finite),
});
const timingsCache = join(tmpdir(), "tenet-check-timings.json");

export function loadTimings(): Record<string, number> {
  if (process.env.CI) return {};
  try {
    const raw = readFileSync(timingsCache, "utf8");
    return { ...Schema.decodeUnknownSync(Schema.fromJsonString(timingsSchema))(raw).files };
  } catch {
    return {};
  }
}

export function saveTimings(observed: Record<string, number>) {
  if (process.env.CI || !Object.keys(observed).length) return;
  try {
    const merged = { version: 1, files: { ...loadTimings(), ...observed } };
    const temp = join(tmpdir(), `tenet-check-timings-${process.pid}-${Date.now()}.json`);
    writeFileSync(temp, JSON.stringify(merged));
    renameSync(temp, timingsCache);
  } catch {
    // Timing hints are strictly best-effort and must never fail verification.
  }
}

export const record = Effect.fn("check.record")(function* (options: {
  expected: Obligation;
  directory: string;
  started: number;
  completed: readonly string[];
}) {
  const { expected, directory, started, completed } = options;
  const fs = yield* FileSystem.FileSystem;
  const result: ExecutionReceipt = {
    ...expected,
    completed,
    outcome: isDeepStrictEqual(expected.selected, completed) ? "passed" : "failed",
    durationMs: performance.now() - started,
  };
  const file = join(directory, expected.guarantee + ".json");
  const cache = process.env.BUN_CACHE_HIT || "unknown";
  yield* fs.writeFileString(file, JSON.stringify({ ...result, runner, cache }) + "\n", {
    flag: "wx",
  });
  console.log(expected.guarantee, result.outcome, Math.round(result.durationMs), "ms");
  return result;
});

export const readReceipts = Effect.fn("check.readReceipts")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* fs.readDirectory(directory, { recursive: true });
  return yield* Effect.forEach(
    files.filter((file) => file.endsWith(".json")),
    (file) =>
      fs
        .readFileString(join(directory, file))
        .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(receipt)))),
  );
});
