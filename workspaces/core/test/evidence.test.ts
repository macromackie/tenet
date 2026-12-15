import { Effect } from "effect";
import { expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import schema from "../schemas/check.schema.json";
import { exitCode } from "../src/cli/index.ts";
import type * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import * as K from "../src/kernel/index.ts";

const conforms = new Ajv2020({ strict: true }).compile(schema);
const restore = (...args: Parameters<typeof E.restore<never, never>>) =>
  Effect.runPromise(E.restore(...args));
const timing = { total_ms: 12, first_diagnostic_ms: 2.5 };

function item(subject: string): C.Obligation {
  const cell: C.Cell = "head/head";
  const identity = { cell, clause: "api#exports", subject, scope: "file" };
  return {
    ...identity,
    id: K.fingerprint(identity),
    requirement: K.fingerprint("No private exports"),
    target: subject,
    binding: { kind: "embedded", rule: "exports" },
  };
}

const a = item("a.ts");
const b = item("b.ts");
const inv: C.Inventory = {
  basePolicy: K.fingerprint("base policy"),
  policy: K.fingerprint("policy"),
  baseSnapshot: K.fingerprint("base"),
  snapshot: K.fingerprint("head"),
  scope: "changed",
  mode: "mechanical",
  items: [a, b],
  emptyReason: null,
};

const defect: C.Defect = {
  path: a.subject,
  line: 9,
  column: 3,
  severity: "error",
  code: "private",
  anchor: "export:hidden",
  message: "Private export",
  observed: "hidden is exported",
  expected: "Keep hidden private",
  consequence: "Callers can depend on hidden",
  guidance: "Remove the export",
};

const deps = [{ key: { name: "graph.components", version: 2, input: "." }, hash: inv.snapshot }];
function proof(
  obligation: C.Obligation,
  change: Partial<C.Observation> = {},
  reused = false,
): E.Proof {
  const support = { subject: obligation.subject };
  const value = { id: obligation.id, support, gap: null, failures: [], ...change };
  const input = { id: obligation.id, requirement: obligation.requirement, snapshot: inv.snapshot };
  const key = { name: "exports", version: 1, input };
  return {
    obligation,
    verifier: "embedded:exports",
    trace: { value, root: { key, hash: K.fingerprint(value) }, deps, reused },
  };
}

const violation: E.ObligationAssessment = {
  id: a.id,
  outcome: "violated",
  proof: proof(a, { failures: [defect] }),
};
const clearance: E.ObligationAssessment = { id: b.id, outcome: "holds", proof: proof(b, {}, true) };

function check(
  results: readonly E.ObligationAssessment[],
  end: E.End = "finished",
  selection = inv,
) {
  return Effect.runSync(E.seal("R1", selection, results, timing, end));
}

test("balanced counts cannot hide a duplicate, an unknown ID or a missing reason", () => {
  expect(() => check([violation, violation])).toThrow();
  expect(() => check([violation, { ...clearance, id: item("other").id }])).toThrow();
  expect(() => check([violation], "finished", { ...inv, items: [a, a] })).toThrow();
  const forged = { ...a, id: b.id };
  expect(() => check([], "finished", { ...inv, items: [forged] })).toThrow();
  expect(() => check([{ id: a.id, outcome: "excluded", reason: " " }])).toThrow();
  expect(() => check([{ id: a.id, outcome: "unverified", reason: "" }])).toThrow();
});

test("an empty selection needs an explanation", () => {
  function empty(emptyReason: string | null) {
    return Effect.runSync(E.seal("R1", { ...inv, items: [], emptyReason }, [], timing, "finished"));
  }
  expect(() => empty(null)).toThrow();
  expect(() => empty("   ")).toThrow();
  const { report } = empty("No changed files");
  expect(conforms(report)).toBe(true);
  expect(report.complete).toBe(true);
  expect(report.coverage.applicable).toBe(0);
});

test("credit requires a matching obligation, verifier and conclusive observation", () => {
  const { trace } = proof(a);
  const root = { ...trace.root, hash: inv.snapshot };
  const invalid = [
    { ...proof(a), trace: { ...trace, root } },
    { ...proof(a), verifier: "embedded:other" },
    proof(a, { support: null }),
    proof(a, { support: {} }),
    proof(a, { support: { subject: b.subject } }),
    proof(a, { support: { snapshot: inv.baseSnapshot } }),
    proof({ ...a, subject: b.subject }),
    proof({ ...a, requirement: b.id }),
    proof({ ...a, scope: "edge" }),
    proof({ ...a, cell: "base/base" }),
    proof({ ...a, clause: "other" }),
    proof(b, { id: a.id }),
    proof(a, { id: b.id }),
    { ...proof(a), verifier: " " },
    proof(a, { gap: "timeout" }),
    proof(a, { failures: [defect] }),
  ];
  for (const p of invalid) {
    expect(() => check([{ id: a.id, outcome: "holds", proof: p }])).toThrow();
  }
  expect(() => check([{ id: a.id, outcome: "violated", proof: proof(a) }])).toThrow();
  const edited = { ...inv, snapshot: K.fingerprint("edited b.ts"), items: [item("b.ts")] };
  expect(() => check([clearance], "finished", edited)).toThrow();
  expect(() => check([clearance], "finished", { ...edited, items: [b] })).toThrow();
});

test("a violation survives cancellation and missing assessments stay visible", () => {
  const { report, manifest } = check([violation], "cancelled");
  expect(conforms(report)).toBe(true);
  expect(report.complete).toBe(false);
  const counts = { applicable: 2, requested: 2, holds: 0, violated: 1 };
  expect(report.coverage).toEqual({ ...counts, reused: 0, excluded: 0, unverified: 1 });
  expect(report.obligations[1]).toMatchObject({
    id: b.id,
    outcome: "unverified",
    reason: expect.stringMatching(/\S/),
    reused: false,
    evidence: [],
  });
  expect(report.findings[0]).toMatchObject({
    id: "F1",
    ask: "R1/F1",
    by: "embedded:exports",
    evidence: report.obligations[0]?.evidence,
  });
  expect(manifest.links).toEqual({ F1: a.id });
  expect(check([violation]).report.complete).toBe(false);
  expect(check([violation, clearance], "failed").report.complete).toBe(false);
});

test("exclusions stay outside requested work and reused results count once", async () => {
  const semantic = { ...a, binding: { kind: "semantic" } } satisfies C.Obligation;
  const selection = { ...inv, items: [semantic, b] };
  const excluded: E.ObligationAssessment = { id: a.id, outcome: "excluded", reason: "Semantic" };
  expect(() => check([excluded])).toThrow();
  expect(() => check([excluded], "finished", { ...selection, mode: "full" })).toThrow();
  const { report, manifest, bytes, objects } = check([excluded, clearance], "finished", selection);
  const forged = { ...manifest, inventory: inv };
  expect(() => Effect.runSync(E.validateReport(report, forged))).toThrow();
  await expect(restore(bytes, forged, (key) => Effect.succeed(objects.get(key)))).rejects.toThrow();
  expect(conforms(report)).toBe(true);
  expect(report.complete).toBe(true);
  const counts = { applicable: 2, requested: 1, holds: 1, violated: 0 };
  expect(report.coverage).toEqual({ ...counts, reused: 1, excluded: 1, unverified: 0 });
});

test("finding identity survives movement and diagnostic rewrites", () => {
  const original = E.findingFingerprint(a, defect);
  const wording = { message: "m", observed: "o", expected: "e", consequence: "c", guidance: "g" };
  const edited = { ...defect, ...wording, line: 3, column: 7 };
  expect(E.findingFingerprint(a, { ...edited, path: "./a.ts" })).toBe(original);
  expect(E.findingFingerprint(a, { ...edited, path: "b.ts" })).not.toBe(original);
  expect(E.findingFingerprint(b, edited)).not.toBe(original);
  expect(E.findingFingerprint(a, { ...edited, anchor: "other" })).not.toBe(original);
  expect(E.findingFingerprint(a, { ...edited, code: "other" })).not.toBe(original);
});

test("canonical bytes and ordered findings survive persistence and reversed arrival", async () => {
  const failures = [defect, { ...defect, line: 1, anchor: "export:other" }];
  const result = { ...violation, proof: proof(a, { failures, gap: "partial scan" }) };
  const sealed = check([clearance, result]);
  const { report, objects, bytes, manifest } = sealed;
  expect(bytes).toBe(check([result, clearance]).bytes);
  expect(conforms(JSON.parse(bytes))).toBe(true);
  expect(report.complete).toBe(false);
  expect(report.coverage.unverified).toBe(0);
  expect(report.obligations[0]).toMatchObject({ outcome: "violated", reason: "partial scan" });
  expect(exitCode(sealed)).toBe(1);
  const falseCredit = { ...report, complete: true };
  expect(() => Effect.runSync(E.validateReport(falseCredit, manifest))).toThrow();
  const load = (key: K.Digest) => Effect.succeed(objects.get(key));
  await expect(restore(JSON.stringify(falseCredit), manifest, load)).rejects.toThrow();
  expect(report.cost_usd).toBe(0);
  expect(report.findings.map((f) => f.line)).toEqual([1, 9]);
  expect(manifest.links).toEqual({ F1: a.id, F2: a.id });
  const shared = K.fingerprint(deps);
  expect(objects.size).toBe(3);
  expect(objects.get(shared)).toEqual(deps);
  const corrupt = (key: K.Digest) => Effect.succeed(key === shared ? [] : objects.get(key));
  await expect(restore(bytes, manifest, corrupt)).rejects.toThrow();
  for (const [key, value] of objects) expect(K.fingerprint(value)).toBe(key);
  const copy = (key: K.Digest) => Effect.succeed(structuredClone(objects.get(key)));
  const restored = await restore(bytes, structuredClone(manifest), copy);
  expect(restored).toEqual(sealed);
});

test("structural checks reject malformed reports independently of the seal", () => {
  const { report: r, manifest } = check([violation]);
  const [f] = r.findings;
  const [row, missing] = r.obligations;
  const invalid = [
    { ...r, extra: 1 },
    { ...r, schema: "tenet.check/3" },
    { ...r, cost_usd: -1 },
    { ...r, scope: ["x", "x"] },
    { ...r, mode: "invalid" },
    { ...r, timing: { ...timing, extra: 0 } },
    { ...r, timing: { total_ms: 0, first_diagnostic_ms: -1 } },
    { ...r, coverage: { ...r.coverage, extra: 1 } },
    ...[
      { extra: 1 },
      { ask: "x" },
      { severity: "fatal" },
      { line: 0 },
      { by: "" },
      { evidence: [] },
    ].map((change) => ({ ...r, findings: [{ ...f, ...change }] })),
    ...[{ extra: 1 }, { evidence: [] }, { reused: 0 }].map((change) => ({
      ...r,
      obligations: [{ ...row, ...change }, missing],
    })),
    { ...r, obligations: [row, { ...missing, reused: true }] },
  ];
  for (const raw of invalid) {
    expect(conforms(raw)).toBe(false);
    expect(() => Effect.runSync(E.validateReport(raw, manifest))).toThrow();
  }
});

test("both boundaries reject false coverage, substituted rows and orphan findings", async () => {
  const { report: r, manifest, objects, bytes } = check([violation]);
  const load = (key: K.Digest) => Effect.succeed(objects.get(key));
  expect(Effect.runSync(E.validateReport(r, manifest))).toEqual(r);
  expect((await restore(bytes, manifest, load)).report).toEqual(r);
  const [row, missing] = r.obligations;
  const fabricated = [
    { ...r, complete: true },
    { ...r, snapshot: inv.baseSnapshot },
    { ...r, findings: [] },
    { ...r, obligations: [row, row] },
    { ...r, obligations: [row] },
    { ...r, obligations: [{ ...row, subject: b.subject }, missing] },
    { ...r, coverage: { ...r.coverage, reused: 1 } },
    { ...r, coverage: { ...r.coverage, holds: 1, violated: 0 } },
  ];
  for (const raw of fabricated) {
    expect(() => Effect.runSync(E.validateReport(raw, manifest))).toThrow();
    await expect(restore(JSON.stringify(raw), manifest, load)).rejects.toThrow();
  }
  for (const links of [{}, { F1: b.id }, { F1: a.id, F2: a.id }]) {
    expect(() => Effect.runSync(E.validateReport(r, { ...manifest, links }))).toThrow();
    await expect(restore(bytes, { ...manifest, links }, load)).rejects.toThrow();
  }
});

test("restore checks report and metadata integrity before loading content-addressed proofs", async () => {
  const { bytes, manifest, objects } = check([violation, clearance]);
  const reads: K.Digest[] = [];
  const load = (key: K.Digest) => {
    reads.push(key);
    return Effect.succeed(objects.get(key));
  };
  await expect(restore(bytes + " ", manifest, load)).rejects.toThrow();
  for (const meta of [
    null,
    { ...manifest, extra: true },
    { ...manifest, digest: inv.policy },
    { ...manifest, inventory: { ...inv, extra: true } },
    { ...manifest, inventory: { ...inv, items: [{ ...a, binding: null }, b] } },
    { ...manifest, inventory: { ...inv, policy: inv.basePolicy } },
  ]) {
    await expect(restore(bytes, meta, load)).rejects.toThrow();
  }
  expect(reads).toEqual([]);
  await expect(restore(bytes, manifest, () => Effect.succeed(undefined))).rejects.toThrow();
  const changed = { ...proof(a, { failures: [defect] }), verifier: "different" };
  await expect(restore(bytes, manifest, () => Effect.succeed(changed))).rejects.toThrow(/hash/i);
});
