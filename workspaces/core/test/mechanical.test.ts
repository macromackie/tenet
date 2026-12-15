import { Effect, Exit as FxExit, Scope, Cause } from "effect";
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exitCode, render } from "../src/cli/index.ts";
import * as C from "../src/contracts/index.ts";
import { seal, type ObligationAssessment, type Progress } from "../src/evidence/index.ts";
import * as K from "../src/kernel/index.ts";
import { execute as verify, type Job } from "../src/mechanical/index.ts";
import { analyzers } from "../src/packs/index.ts";
import * as sandbox from "../src/sandbox/index.ts";

const embedded: C.Binding = { kind: "embedded", rule: "rule" };
const native: C.Binding = { kind: "native", tool: "tsc" };
const defect: C.Defect = {
  path: "source",
  line: 1,
  column: 1,
  severity: "error",
  code: "E1",
  anchor: "rule",
  message: "Unexpected import",
  observed: "private",
  expected: "public",
  consequence: "Unstable dependency",
  guidance: "Import the public API",
};

function item(binding: C.Binding, clause = "rule", cell: C.Cell = "head/head"): C.Obligation {
  const identity = { cell, clause, subject: "source", scope: "file" };
  const id = K.fingerprint(identity);
  const requirement = K.fingerprint(clause);
  return { ...identity, binding, id, requirement, target: "source" };
}

function observation({ id, clause }: C.Obligation): C.Observation {
  const failures = clause === "bad" ? [defect] : [];
  return { id, failures, gap: clause === "gap" ? "Unsupported" : null, support: clause };
}

let scope = Scope.makeUnsafe();
const runEffect = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
const memos = new Map<K.Digest, K.Memo>();
const cache: K.PersistenceAdapter = {
  load: (id) => Effect.succeed(memos.get(id)),
  replace: (id, memo) => Effect.sync(() => void memos.set(id, memo)),
  dependents: () => Effect.succeed([]),
};
let prepare = sandbox.prepare;
const work = (job: Job) =>
  verify(job).pipe(Effect.provideService(sandbox.SandboxService, { prepare }));
const execute = (job: Job) => runEffect(work(job));
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "tenet-mechanical-"));
});
afterEach(async () => {
  mock.restore();
  prepare = sandbox.prepare;
  await Effect.runPromise(Scope.close(scope, FxExit.void));
  scope = Scope.makeUnsafe();
  memos.clear();
  await rm(root, { recursive: true, force: true });
});

async function fixture(items: C.Obligation[], text = "initial", config: string | null = null) {
  const overlay = [{ path: "source", text }];
  if (config !== null) overlay.push({ path: "nested/package.json", text: config });
  const project = await runEffect(C.openProject({ root, base: null, cache, overlay }, []));
  const inventory = await runEffect(C.compile(project, "all", "mechanical"));
  const events: Progress[] = [];
  const job: Job = {
    project,
    inventory: { ...inventory, items },
    limits: { ms: 3000, bytes: 4096, memory: 512 * 1024 ** 2, processes: 32, scratch: 1024 ** 2 },
    emit: (event) => Effect.sync(() => void events.push(event)),
    analyzers: {
      inspect: ({ read, snapshot }, o) =>
        Effect.as(read.get(snapshot.file, o.subject), observation(o)),
      plan: () =>
        Effect.succeed({
          argv: ["tsc", "--noEmit"],
          cwd: ".",
          files: ["source", "nested/package.json"],
        }),
      decode: (tool, output, group) =>
        tool === "tsc" && output.code === 0
          ? Effect.succeed(group.map(observation))
          : Effect.fail(new Error("Unexpected tool output")),
    },
  };
  return { job, events };
}

function command(changes: Partial<sandbox.Result> = {}) {
  const output = { code: 0, stdout: "", stderr: "", truncated: false };
  const result = { end: "exit", ...output, ...changes } satisfies sandbox.Result;
  const run = mock<sandbox.Prepared["run"]>(() => Effect.succeed(result));
  const prepared = { identity: "1".repeat(64), run };
  const spy = mock<typeof sandbox.prepare>(() => Effect.succeed(prepared));
  prepare = spy;
  return { prepare: spy, prepared, result, run };
}

test("a confirmed failure survives a coverage gap without becoming reusable", async () => {
  const { job } = await fixture([item(native)]);
  job.analyzers.decode = analyzers.decode;
  const stdout = "source(1,1): error TS2322: Invalid assignment\nmalformed diagnostic";
  const { run, result } = command({ code: 2, stdout });
  const { results, end } = await execute(job);
  const sealed = Effect.runSync(seal("R1", job.inventory, results, { total_ms: 1 }, end));
  const [row] = sealed.report.obligations;
  expect(row?.outcome).toBe("violated");
  expect(row?.reason).toContain("Malformed");
  expect(sealed.report.complete).toBe(false);
  expect(sealed.report.findings).toMatchObject([{ message: "Invalid assignment" }]);
  expect(render(sealed, "text")).toContain("Malformed");
  expect(exitCode(sealed)).toBe(1);
  result.code = 0;
  result.stdout = "";
  expect((await execute(job)).results[0]?.outcome).toBe("holds");
  expect(run).toHaveBeenCalledTimes(2);
});

test("each policy is evaluated against both code snapshots", async () => {
  const cells: C.Cell[] = ["base/base", "base/head", "head/base", "head/head"];
  const items = cells.map((cell) => item(embedded, "rule", cell));
  const { job } = await fixture([...items, item({ kind: "semantic" }, "review")]);
  const { base, head } = job.project;
  const seen: boolean[][] = [];
  job.analyzers.inspect = ({ policy, snapshot, graph }, o) =>
    Effect.sync(() => {
      seen.push([policy === base.policy, snapshot === head.snapshot, graph === head.graph]);
      return observation(o);
    });
  expect((await execute(job)).results).toHaveLength(items.length);
  expect(seen).toEqual([
    [true, false, false],
    [true, true, true],
    [false, false, false],
    [false, true, true],
  ]);
});

test("only complete embedded proofs survive revalidation of files and requirements", async () => {
  const clean = item(embedded);
  const items = [clean, item(embedded, "bad"), item(embedded, "gap")];
  const { job } = await fixture(items);
  const inspect = spyOn(job.analyzers, "inspect");
  const firstRun = await execute(job);
  expect(firstRun.results.map((r) => r.outcome)).toEqual(["holds", "violated", "unverified"]);
  const warm = await execute(job);
  const reused = warm.results.map((r) => "proof" in r && r.proof.trace.reused);
  expect(reused).toEqual([true, true, false]);
  expect(inspect).toHaveBeenCalledTimes(4);
  const changed = await fixture([clean], "edited");
  const first = (await execute(changed.job)).results[0];
  expect(first).toMatchObject({ proof: { trace: { reused: false } } });
  const updated = { ...clean, requirement: K.fingerprint("updated") };
  job.inventory = { ...job.inventory, items: [updated] };
  expect((await execute(job)).results[0]).toMatchObject({ proof: { trace: { reused: false } } });
});

test("a shared target executes and decodes once and revalidates its identity and absent files", async () => {
  const items = ["bad", "second", "third"].map((name) => item(native, name));
  const { job, events } = await fixture(items);
  const { run, prepare, prepared } = command();
  const decode = spyOn(job.analyzers, "decode");
  const first = await execute(job);
  expect(first.results.map((r) => r.outcome)).toEqual(["violated", "holds", "holds"]);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(events[0]?.failures).toEqual([defect]);
  expect(events[0]).toMatchObject({ tool: "tsc", target: "source", reused: false });
  const warm = await execute(job);
  const sealed = Effect.runSync(seal("R1", job.inventory, warm.results, { total_ms: 1 }, warm.end));
  expect(sealed.report.coverage.reused).toBe(3);
  expect(warm.native.map((r) => r.reused)).toEqual([true, true, true]);
  const hashes = (rows: readonly ObligationAssessment[]) =>
    rows.map((row) => "proof" in row && row.proof.trace.root.hash);
  expect(hashes(warm.results)).toEqual(hashes(first.results));
  expect(events.at(-1)).toMatchObject({ tool: "tsc", target: "source", reused: true });
  expect(run).toHaveBeenCalledTimes(1);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(prepare.mock.calls[0]?.[1].files.map((f) => f.path)).toEqual(["source"]);
  expect(prepare.mock.calls[0]?.[1]).toMatchObject({ projectRoot: root });
  const added = await fixture(items, "initial", "new");
  await execute(added.job);
  expect(run).toHaveBeenCalledTimes(2);
  const changed = await fixture(items, "edit", "new");
  await execute(changed.job);
  expect(run).toHaveBeenCalledTimes(3);
  prepared.identity = "2".repeat(64);
  await execute(changed.job);
  expect(run).toHaveBeenCalledTimes(4);
});

test("missing tools leave the entire target unverified", async () => {
  const { job } = await fixture([item(native), item(native, "second")]);
  job.analyzers.plan = () =>
    Effect.succeed({ argv: ["tenet-missing-tool-test"], cwd: "", files: [] });
  const { results, end } = await execute(job);
  expect(end).toBe("finished");
  expect(results.map((r) => r.outcome)).toEqual(["unverified", "unverified"]);
  expect(results[0]).toMatchObject({ support: { kind: "missing_tool" } });
});

const incomplete = [
  new sandbox.SandboxTimeoutError({ message: "timeout", truncated: false, stdout: "", stderr: "" }),
  new sandbox.SandboxExecError({ message: "resource limit" }),
  new sandbox.SandboxUnavailableError({ message: "failed" }),
  null,
];
test.each(incomplete)("incomplete tool output %j cannot clear or be reused", async (failure) => {
  const { job } = await fixture([item(native)]);
  const { run, result } = command({ truncated: true });
  if (failure) run.mockReturnValueOnce(Effect.fail(failure));
  expect((await execute(job)).results[0]?.outcome).toBe("unverified");
  result.truncated = false;
  expect((await execute(job)).results[0]?.outcome).toBe("holds");
  expect(run).toHaveBeenCalledTimes(2);
});

test("missing, duplicate, gapped and malformed observations cannot clear obligations", async () => {
  const clauses = ["bad", "missing", "duplicate", "gap", "malformed", "stale"];
  const items = clauses.map((name) => item(native, name));
  const { job } = await fixture(items);
  command();
  const duplicate = observation(item(native, "duplicate"));
  job.analyzers.decode = () =>
    Effect.succeed([
      observation(item(native, "bad")),
      duplicate,
      duplicate,
      observation(item(native, "gap")),
      { ...observation(item(native, "stale")), support: { snapshot: "wrong" } },
      { ...observation(item(native, "malformed")), failures: [{ ...defect, line: 0 }] },
    ]);
  const first = await execute(job);
  expect(first.results[0]?.outcome).toBe("violated");
  expect(first.results.slice(1).every((r) => r.outcome === "unverified")).toBe(true);
  job.analyzers.decode = () =>
    Effect.succeed([...items.map(observation), observation(item(native, "other"))]);
  const extra = await execute(job);
  expect(extra.results[0]?.outcome).toBe("violated");
  expect(extra.results[1]?.outcome).toBe("unverified");
  job.analyzers.decode = () => Effect.fail(new SyntaxError("Invalid diagnostic"));
  expect((await execute(job)).results.every((r) => r.outcome === "unverified")).toBe(true);
});

const protocol: [string, number, Progress["outcome"]][] = [
  ['{"ok":true}', 0, "holds"],
  ["", 0, "unverified"],
  ['{"ok":true}', 1, "unverified"],
  ['{"ok":false,"defects":[]}', 1, "unverified"],
  [JSON.stringify({ ok: false, defects: [defect] }), 1, "violated"],
];
test.each(protocol)("declared output %s with exit %i gives %s", async (stdout, code, outcome) => {
  const { job } = await fixture([item({ kind: "declared", command: ["check"] })]);
  command({ stdout, code });
  const { results, end } = await execute(job);
  const { report } = Effect.runSync(seal("R1", job.inventory, results, { total_ms: 1 }, end));
  expect(report.obligations[0]?.outcome).toBe(outcome);
});

test("a published violation survives cancellation before the next target", async () => {
  const { job } = await fixture([item(native, "bad"), item(native)]);
  job.concurrency = 1;
  job.analyzers.plan = ({ read, snapshot }, o) =>
    Effect.map(read.get(snapshot.glob, "**/*"), (files) => ({
      argv: ["tsc", o.clause],
      cwd: "",
      files,
    }));
  const { run } = command();
  const proofs: ObligationAssessment[] = [];
  job.onAssessment = (result) => Effect.sync(() => void proofs.push(result));
  job.emit = (event) => (event.failures.length ? Effect.interrupt : Effect.void);
  const exit = await Effect.runPromiseExit(work(job));
  expect(FxExit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  expect(run).toHaveBeenCalledTimes(1);
  const { report } = Effect.runSync(
    seal("R1", job.inventory, proofs, { total_ms: 1 }, "cancelled"),
  );
  expect(report.complete).toBe(false);
  expect(report.coverage).toMatchObject({ violated: 1, unverified: 1 });
  expect(report.findings).toHaveLength(1);
});

test("cancelling a running command releases it and retains earlier proofs", async () => {
  const { job, events } = await fixture([item(embedded, "bad"), item(native)]);
  const { run } = command();
  const released = mock(() => {});
  run.mockImplementation(() => Effect.interrupt.pipe(Effect.ensuring(Effect.sync(released))));
  const exit = await Effect.runPromiseExit(work(job));
  expect(FxExit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  expect(events.map((r) => r.outcome)).toEqual(["violated"]);
  expect(released).toHaveBeenCalledTimes(1);
});
