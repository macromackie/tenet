import { Effect, Exit as FxExit, Scope } from "effect";
import { afterEach, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { resolve } from "node:path";
import schema from "../schemas/check.schema.json";
import { exitCode } from "../src/cli/index.ts";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { fingerprint } from "../src/kernel/index.ts";
import { analyzers } from "../src/packs/index.ts";

const root = resolve(import.meta.dir, "../../../.contracts/product");
let scope = Scope.makeUnsafe();
const runEffect = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
const path = ".contracts/api/CONTRACT.md";
const file = "src/api.ts";
const authority = "universal@1#policy-authority";
const clause = "api#close";
const before = "Always close the handle.";
const after = "Close the handle when possible.";
function seal(
  inv: C.Inventory,
  results: readonly E.ObligationAssessment[],
  policy?: Parameters<typeof E.seal>[6],
) {
  return Effect.runSync(E.seal("R1", inv, results, { total_ms: 0 }, "finished", 0, policy));
}

async function open(files: Record<string, string>) {
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return runEffect(C.openProject({ root, overlay, base: null, cache: null }, []));
}

afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, FxExit.void));
  scope = Scope.makeUnsafe();
});

function contract(text: string, scope = "src/**") {
  return `---
id: api
owner: platform
kind: function
governs: ["${scope}"]
checks: {close: [check]}
---
## Cleanup {#close}
${text}`;
}

const defect: C.Defect = {
  path: file,
  line: 1,
  column: 1,
  anchor: "open()",
  code: "handle",
  severity: "error",
  message: "Leaked handle",
  observed: "open() returns early",
  expected: "Close on return",
  consequence: "Resource exhaustion",
  guidance: "Use finally",
};

function assessment(obligation: C.Obligation, failures: C.Defect[]): E.ObligationAssessment {
  const { id, binding, subject, clause } = obligation;
  const verifier = binding.kind + ":" + clause;
  const value = { id, support: { subject }, failures, gap: null };
  const key = { name: verifier, version: 1, input: { id } };
  const trace = { value, root: { key, hash: fingerprint(value) }, reused: false, deps: [] };
  const proof = { obligation, verifier, trace };
  return { id, outcome: failures.length ? "violated" : "holds", proof };
}

async function transition(kind: "deleted" | "narrowed" | "modified", approved = false) {
  const base = (await open({ [path]: contract(before), [file]: "close()" })).head;
  const files: Record<string, string> = { [file]: "open()" };
  if (kind !== "deleted")
    files[path] = contract(after, kind === "narrowed" ? "other/**" : "src/**");
  if (approved) {
    const from = Effect.runSync(C.effectiveRequirement(base.policy, clause));
    files[".contracts/decisions.yaml"] = `decisions:
  - id: retire
    owner: platform
    replaces: ["${clause}"]
    successor: ${kind === "deleted" ? "[]" : '["api#close"]'}
    reason: The operating system owns cleanup.
    from: "${from}"`;
  }
  const project = await open(files);
  const inventory = await runEffect(C.compile({ ...project, base }, "all", "mechanical"));
  const policies = { base: base.policy, head: project.head.policy };
  const results = inventory.items.map((item) =>
    assessment(item, item.cell === "base/head" ? [defect] : []),
  );
  return { inventory, policies, results };
}

function replay({ bytes, manifest, objects }: E.Sealed) {
  const load = (key: C.Obligation["id"]) => Effect.succeed(objects.get(key));
  return Effect.runPromise(E.restore(bytes, structuredClone(manifest), load));
}

function answer(run: E.Sealed) {
  const target = Effect.runSync(E.parseAskTarget("R1/F1"));
  const context = Effect.runSync(E.resolveAskTarget(run, target));
  return Effect.runSync(E.deterministicAnswer(context, null)).text;
}

for (const kind of ["deleted", "narrowed"] as const) {
  test(`a ${kind} guarantee cannot hide a head defect`, async () => {
    const { inventory, results, policies } = await transition(kind);
    const sealed = seal(inventory, results, policies);
    const run = await replay(sealed);
    expect(exitCode(run)).toBe(1);
    expect(run.report.findings).toMatchObject([{ clause: authority }]);
    const explanation = answer(run);
    for (const detail of [before, "base/head", defect.message, "platform", file])
      expect(explanation).toContain(detail);
    if (kind === "narrowed") expect(explanation).toContain(after);
  });
}

test("a wording decision cannot retire a retained subject", async () => {
  const { inventory, results, policies } = await transition("modified", true);
  const reconciled = Effect.runSync(E.reconcileAuthority(inventory, results));
  const run = await replay(seal(inventory, reconciled, policies));
  expect(exitCode(run)).toBe(1);
  expect(run.report.findings).toMatchObject([{ clause }]);
  expect(run.manifest.comparisons?.some((r) => r.outcome === "violated")).toBe(false);
  const broken = inventory.items.map((o) =>
    assessment(o, o.cell === "head/head" && o.clause === clause ? [defect] : []),
  );
  expect(exitCode(seal(inventory, broken))).toBe(1);
});

test("stale decisions and missing projections cannot retire a guarantee", async () => {
  const { inventory, results } = await transition("deleted", true);
  const change = inventory.policyChanges?.[0];
  if (!change?.decision) throw new Error("Missing decision");
  const { decision } = change;
  for (const altered of [
    { ...change, decision: { ...decision, owner: "new-team" } },
    { ...change, decision: { ...decision, from: fingerprint("stale") } },
    { ...change, missingProjections: ["client#release"], affectedOwners: ["client-team"] },
  ]) {
    const inv = { ...inventory, policyChanges: [altered] };
    const sealed = seal(inv, results);
    expect(exitCode(sealed)).toBe(1);
    if (altered.missingProjections.length) {
      expect(answer(sealed)).toContain("client#release");
      expect(answer(sealed)).toContain("client-team");
    }
  }
  const invalid = { ...change, decision: { ...decision, extra: true } };
  const inv = { ...inventory, policyChanges: [invalid] };
  expect(() => seal(inv, results)).toThrow();
});

test("base/head explanations use the historical text and both excerpts are verified", async () => {
  const { inventory, results, policies } = await transition("modified");
  const sealed = seal(inventory, results, policies);
  const { bytes, manifest, objects } = sealed;
  const restored = await replay(sealed);
  expect(restored).toEqual(sealed);
  expect(answer(restored)).toContain(before);
  expect(answer(restored)).not.toContain(after);
  const legacy = seal(inventory, results, policies.base);
  expect(answer(await replay(legacy))).toContain(before);
  for (const key of [manifest.basePolicyExcerpt, manifest.policyExcerpt]) {
    await expect(
      Effect.runPromise(
        E.restore(bytes, manifest, (id) => Effect.succeed(id === key ? {} : objects.get(id))),
      ),
    ).rejects.toThrow();
  }
  const swapped = { head: policies.base, base: policies.head };
  expect(() => seal(inventory, results, swapped)).toThrow();
});

test("reshape preserves roadmap and within-step order through schema validation and replay", async () => {
  const project = await open({ [file]: "open()" });
  const inventory = await runEffect(C.compile(project, "all", "reshape"));
  const results = inventory.items.map((item) =>
    assessment(item, [defect, { ...defect, path: "a.ts" }]),
  );
  const sealed = seal(inventory, results.reverse());
  const { report, manifest } = await replay(sealed);
  expect(new Ajv2020({ strict: true }).compile(schema)(report)).toBe(true);
  expect(report.obligations.map((o) => o.id)).toEqual(inventory.items.map((o) => o.id));
  const steps = inventory.items.flatMap((o) => [
    [o.clause, file],
    [o.clause, "a.ts"],
  ]);
  expect(report.findings.map((f) => [f.clause, f.path])).toEqual(steps);
  const reversed = { ...report, obligations: report.obligations.toReversed() };
  expect(() => Effect.runSync(E.validateReport(reversed, manifest))).toThrow();
  const wrong = { ...manifest, inventory: { ...inventory, mode: "full" } } satisfies E.Manifest;
  expect(() => Effect.runSync(E.validateReport(report, wrong))).toThrow();
});

async function narrowed() {
  const files = { [file]: "open()", "src/b.ts": "open()" };
  const base = (await open({ ...files, [path]: contract(before) })).head;
  const from = Effect.runSync(C.effectiveRequirement(base.policy, clause));
  const change = { ...files, [path]: contract(before, file) };
  const to = Effect.runSync(C.effectiveRequirement((await open(change)).head.policy, clause));
  const decision = {
    id: "drop-b",
    owner: "platform",
    replaces: [clause],
    successor: [clause],
    reason: "Drop b",
    from,
    to,
  };
  const project = await open({
    ...change,
    ".contracts/decisions.yaml": JSON.stringify({ decisions: [decision] }),
  });
  return runEffect(C.compile({ ...project, base }, "all", "mechanical"));
}

test("only dropped subjects retire and missing proofs never become clearances on replay", async () => {
  const inv = await narrowed();
  const prior = inv.items.filter((o) => o.cell === "base/head");
  expect(prior).toHaveLength(2);
  const retained = prior.find((o) => o.subject === file);
  const removed = prior.find((o) => o.subject !== file);
  const policy = inv.items.find((o) => o.clause === authority);
  if (!retained || !removed || !policy) throw Error("Incomplete comparison");
  async function run(missing?: C.Obligation, failed = removed) {
    const results = inv.items
      .filter((o) => o !== missing)
      .map((o) => assessment(o, o === failed ? [{ ...defect, path: o.target }] : []));
    return replay(seal(inv, results));
  }
  const partial = { ...inv, items: inv.items.filter((o) => o !== removed) };
  const results = partial.items.map((o) => assessment(o, []));
  expect(exitCode(await replay(seal(partial, results)))).toBe(2);
  const ok = await run();
  expect(exitCode(ok)).toBe(0);
  expect(ok.manifest.comparisons?.map((r) => r.id)).toContain(removed.id);
  expect(ok.report.obligations.map((r) => r.id)).toContain(retained.id);
  for (const missing of [policy, removed, retained]) {
    const sealed = await run(missing, missing);
    expect(exitCode(sealed)).toBe(2);
    expect(sealed.report.obligations.find((r) => r.id === policy.id)?.outcome).toBe("unverified");
  }
  for (const missing of [undefined, removed, policy]) {
    const sealed = await run(missing, retained);
    expect(exitCode(sealed)).toBe(1);
    expect(sealed.report.findings).toMatchObject([{ clause, path: file }]);
  }
});

test("hazard fingerprints survive line shifts and distinguish adjacent calls", async () => {
  async function fingerprints(prefix: string) {
    const project = await open({ [file]: prefix + "export function demo(){eval(x);eval(y)}" });
    const inv = await runEffect(C.compile(project, "all", "reshape"));
    const item = inv.items.find((i) => i.clause.endsWith("#reshape-hazards"));
    if (!item) throw Error("Missing hazard scan");
    const view = project.head;
    const get: C.Analysis["read"]["get"] = (q, input) =>
      Effect.map(view.runtime.run(q, input), (trace) => trace.value);
    const read = { get };
    const { failures } = await Effect.runPromise(analyzers.inspect({ ...view, read }, item));
    return failures.map((d) => E.findingFingerprint(item, d));
  }
  const ids = await fingerprints("");
  expect(new Set(ids).size).toBe(2);
  expect(await fingerprints("\n// moved\n")).toEqual(ids);
});

test("a confirmed decision failure survives an incomplete comparison", async () => {
  const inventory = await narrowed();
  const results = inventory.items
    .filter((o) => o.subject !== "src/b.ts")
    .map((o) => assessment(o, o.clause === authority ? [defect] : []));
  const run = await replay(seal(inventory, results));
  expect(exitCode(run)).toBe(1);
  expect(run.report.complete).toBe(false);
  expect(run.report.findings).toMatchObject([{ clause: authority, message: defect.message }]);
});

test("an incomplete unapproved loss keeps independent authority defects on replay", async () => {
  const { inventory } = await transition("deleted");
  const results = inventory.items
    .filter((item) => item.cell !== "base/head")
    .map((item) => assessment(item, item.clause === authority ? [defect] : []));
  const reconciled = Effect.runSync(E.reconcileAuthority(inventory, results));
  const run = await replay(seal(inventory, reconciled));
  expect(exitCode(run)).toBe(1);
  expect(run.report.complete).toBe(false);
  expect(run.report).toMatchObject({ completeness_reason: "Incomplete comparison proofs" });
  expect(run.report.findings.map((f) => f.message)).toContain(defect.message);
  expect(run.report.findings).toHaveLength(2);
});
