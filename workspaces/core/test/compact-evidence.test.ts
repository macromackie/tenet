import { Database } from "bun:sqlite";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli/index.ts";
import { openStore } from "../src/storage/index.ts";
import { Effect, Schema } from "effect";
import { expect, test } from "bun:test";
import type { Inventory, Obligation } from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { dependency, fingerprint } from "../src/kernel/index.ts";

const requirement = fingerprint("No implicit transitions");
function claim(index: number): Obligation {
  const clause = "api#rule" + Math.floor(index / 1000);
  const subject = "src/" + (index % 1000) + ".ts";
  const identity = { cell: "head/head", clause, subject, scope: "file" } as const;
  return {
    ...identity,
    id: fingerprint(identity),
    requirement,
    target: subject,
    binding: { kind: "semantic" },
  };
}

function inventory(items: Obligation[]): Inventory {
  const snapshot = fingerprint("source"),
    policy = fingerprint("policy");
  return {
    items,
    basePolicy: policy,
    policy,
    snapshot,
    baseSnapshot: snapshot,
    mode: "mechanical",
    scope: "all",
    emptyReason: null,
  };
}
function seal(items: Obligation[]) {
  return Effect.runPromise(E.seal("R1", inventory(items), [], { total_ms: 5 }, "finished"));
}

test("151,634 semantic obligations share a dictionary and never enter verification", async () => {
  const size = 151634;
  const inv = inventory(Array.from(Array(size).keys(), claim));
  const prepared = await Effect.runPromise(E.prepareInventory(inv));
  expect(prepared.inventory.items).toEqual([]);
  const sealed = await Effect.runPromise(prepared.seal("R1", [], { total_ms: 1 }, "finished"));
  const { report, manifest } = sealed;
  if (report.schema !== "tenet.check/2") throw Error("Missing compact report");
  expect(report.obligations).toEqual([]);
  expect(report.exclusions).toHaveLength(152);
  expect(report.exclusions.at(-1)?.count).toBe(634);
  expect(report.coverage).toEqual({
    applicable: size,
    requested: 0,
    excluded: size,
    holds: 0,
    violated: 0,
    unverified: 0,
    reused: 0,
  });
  expect(manifest.exclusions?.subjects).toHaveLength(1000);
  expect(manifest.exclusions?.groups[0]?.subjects).toHaveLength(1000);
  expect(Buffer.byteLength(sealed.bytes)).toBeLessThan(32000);
  expect(sealed.objects.size).toBe(0);
}, 30000);

test("balanced substitution cannot duplicate a member, group or expanded assessment", async () => {
  const a = claim(1),
    b = claim(2);
  await expect(seal([a, a])).rejects.toThrow();
  await expect(seal([a, { ...b, id: a.id }])).rejects.toThrow();
  const sealed = await seal([b, a]);
  const expanded = E.expand(sealed);
  expect(expanded.obligations.map((r) => r.id)).toEqual([a.id, b.id]);
  const { manifest } = sealed;
  const data = manifest.exclusions;
  const group = data?.groups[0];
  if (!data || !group) throw Error("No exclusions");
  expect(data.subjects).toEqual([a.subject, b.subject]);
  const first = expanded.obligations[0];
  const corrupt = { ...expanded, obligations: [first, first] };
  expect(Effect.runSync(Effect.isFailure(E.validateReport(corrupt, manifest)))).toBeTrue();
  for (const groups of [
    [{ ...group, subjects: [0, 0] }],
    [
      { ...group, subjects: [0] },
      { ...group, subjects: [1] },
    ],
    [{ ...group, subjects: [0, 2] }],
  ]) {
    const exclusions = { ...data, groups };
    expect(Schema.is(E.Exclusions)(exclusions)).toBeFalse();
    const metadata = { ...manifest, exclusions };
    expect(Effect.runSync(Effect.isFailure(E.validateReport(sealed.report, metadata)))).toBeTrue();
  }
  expect(Effect.runSync(E.validateReport(expanded, manifest))).toEqual(expanded);
  expect(
    Effect.runSync(E.restore(sealed.bytes, manifest, () => Effect.succeed(undefined))).bytes,
  ).toBe(sealed.bytes);
});

test("tool failures and graph gaps retain one cause per shared issue", async () => {
  const items = [1, 2, 3, 4].map((i): Obligation => ({
    ...claim(i),
    binding: { kind: "embedded", rule: "imports" },
  }));
  const results = items.map(({ id, target }, i): E.ObligationAssessment => {
    const support = { target, tool: "tsc", kind: "missing_tool", exit_code: null, stderr_head: "" };
    return i < 2
      ? { id, outcome: "unverified", reason: "Missing tsc", support }
      : { id, outcome: "unverified", reason: "Unresolved dependency" };
  });
  const { report } = await Effect.runPromise(
    E.seal("R1", inventory(items), results, { total_ms: 4 }, "finished"),
  );
  expect(report).toMatchObject({
    coverage: { unverified: 4 },
    causes: [
      { kind: "missing_tool", tool: "tsc", count: 2, targets: ["src/1.ts", "src/2.ts"] },
      { kind: "gap", count: 2, targets: ["src/3.ts", "src/4.ts"] },
    ],
  });
});

test("ordered child groups survive sealing, sharing and verified replay", () => {
  const items = [1, 2].map((i): Obligation => ({
    ...claim(i),
    binding: { kind: "embedded", rule: "imports" },
  }));
  const edge = (name: string) => ({
    key: { name, version: 1, input: "." },
    hash: fingerprint(name),
  });
  const leaves = [edge("source"), edge("imports")];
  const results = items.map((obligation, i): E.ObligationAssessment => {
    const { id } = obligation;
    const value = { id, support: "inspected", failures: [], gap: null };
    const root = { ...edge("inspect" + i), hash: fingerprint(value) };
    const deps = [dependency(edge("graph"), structuredClone(leaves))];
    const trace = { root, value, deps, reused: false };
    return { id, outcome: "holds", proof: { obligation, verifier: "embedded:imports", trace } };
  });
  const run = Effect.runSync(E.seal("R", inventory(items), results, { total_ms: 1 }, "finished"));
  const objects = new Map(run.objects);
  expect(objects.get(fingerprint(leaves))).toEqual(leaves);
  expect([...objects.values()].filter(Array.isArray)).toHaveLength(2);
  const restore = () =>
    E.restore(run.bytes, run.manifest, (key) => Effect.succeed(objects.get(key)));
  expect(Effect.runSync(restore()).bytes).toBe(run.bytes);
  objects.set(fingerprint(leaves), leaves.toReversed());
  expect(Effect.runSync(Effect.isFailure(restore()))).toBeTrue();
});

function legacyReport(sealed: E.Sealed): E.CheckReport {
  const { run, scope, snapshot, mode, coverage, complete, findings, cost_usd, obligations } =
    E.expand(sealed);
  return {
    schema: "tenet.check/1",
    run,
    scope,
    snapshot,
    mode,
    coverage,
    complete,
    findings,
    cost_usd,
    obligations,
    timing: { total_ms: 1 },
  };
}

test("v1 loose history remains readable and cannot be republished as a new seal", async () => {
  const root = fs.mkdtempSync(join(tmpdir(), "tenet-legacy-"));
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openStore(root);
          const inv = inventory([claim(1)]);
          const sealed = yield* E.seal("old", inv, [], { total_ms: 1 }, "finished");
          const report = legacyReport(sealed);
          const { run } = report;
          const bytes = JSON.stringify(report);
          const metadata = { inventory: inv, links: {}, end: "finished", comparisons: [] };
          const manifest = JSON.stringify({
            ...metadata,
            digest: fingerprint({ bytes, ...metadata, objects: [] }),
          });
          const dir = join(root, ".tenet/runs/old");
          fs.mkdirSync(dir);
          fs.writeFileSync(join(dir, "report.json"), bytes);
          fs.writeFileSync(join(dir, "manifest.json"), manifest);
          using db = new Database(join(root, ".tenet/index.sqlite"));
          db.query("INSERT INTO runs(id,manifest) VALUES (?,?)").run(run, fingerprint(manifest));
          const restored = yield* store.read(run);
          if (!restored) throw Error("Missing v1 run");
          expect(restored.report).toEqual(report);
          expect((yield* Effect.flip(store.publish(restored))).message).toContain("read-only");
          expect(fs.readFileSync(join(dir, "report.json"), "utf8")).toBe(bytes);
        }),
      ),
    );
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

function stateBytes(dir: string) {
  return fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).reduce((total, path) => {
    const info = fs.statSync(join(dir, path));
    return total + (info.isFile() ? info.size : 0);
  }, 0);
}

function fixture(root: string) {
  const state = join(root, ".tenet");
  const check = async (expected: 0 | 1 = 0) => {
    let bytes = "";
    const io = { cwd: () => root, out: (s: string) => (bytes += s), err: () => {} };
    const exit = await Effect.runPromise(
      main(["check", "--all", "--mechanical", "--json"], "test", io),
    );
    expect(exit, bytes.slice(0, 200)).toBe(expected);
    return Schema.decodeSync(E.ReportBytes)(bytes);
  };
  const persisted = (run: string) =>
    fs
      .readFileSync(join(state, "runs", run, "traces.jsonl"), "utf8")
      .match(/"persistedEmbedded":(\d+)/u)?.[1];
  return { check, persisted };
}

async function invalidate(root: string, source: string[], holds: number) {
  const state = join(root, ".tenet");
  const { check, persisted } = fixture(root);
  {
    using db = new Database(join(state, "index.sqlite"));
    db.run("UPDATE query_chunks SET data='damaged'");
  }
  const repaired = await check();
  expect(persisted(repaired.run)).toBe("0");
  expect(repaired.coverage.holds).toBe(holds);
  expect(Number(persisted((await check()).run))).toBeGreaterThan(0);
  fs.writeFileSync(
    join(root, "index.ts"),
    source.concat(source.map((s) => s.replace(" f", " g"))).join("\n"),
  );
  const changed = await check(1);
  expect(persisted(changed.run)).toBe("0");
  expect(changed.findings.some((f) => f.clause === "universal@1#file-ceiling")).toBe(true);
}

test("a warm mechanical check shares its block and replays after the cold run expires", async () => {
  const root = fs.mkdtempSync(join(tmpdir(), "tenet-shared-"));
  const state = join(root, ".tenet");
  const objects = join(state, "objects");
  const { check, persisted } = fixture(root);
  try {
    fs.writeFileSync(
      join(root, "tenet.toml"),
      'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"',
    );
    const source = Array.from(
      { length: 250 },
      (...[, i]) => `export function f${i}(){return ${i};}`,
    );
    fs.writeFileSync(join(root, "index.ts"), source.join("\n"));
    const first = await check();
    const before = stateBytes(state);
    const blocks = fs.readdirSync(objects);
    expect(blocks).toHaveLength(1);
    const warm = await check();
    expect(persisted(first.run)).toBe("0");
    expect(Number(persisted(warm.run))).toBeGreaterThan(0);
    expect(warm.run).not.toBe(first.run);
    expect(warm.coverage.reused).toBeGreaterThan(0);
    expect(fs.readdirSync(objects)).toEqual(blocks);
    expect(stateBytes(state) - before).toBeLessThan(64 * 1024);
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openStore(root);
          yield* store.gc({ runs: 1, bytes: Infinity });
          expect(yield* store.read(first.run)).toBeNull();
          expect((yield* store.read(warm.run))?.report).toEqual(warm);
        }),
      ),
    );
    await invalidate(root, source, first.coverage.holds);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 30000);
