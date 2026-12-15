import { Effect, Exit, Scope } from "effect";
import assert from "node:assert/strict";
import { afterEach, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import schema from "../schemas/check.schema.json";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { Investigation } from "../src/review/boundary.ts";
import { resolveChallenge, validateChallenge } from "../src/review/challenge.ts";
import { verifyCitation } from "../src/review/citations.ts";
import { lookupProof, materializeProof } from "../src/review/proof.ts";
import { readFile, search } from "../src/review/read.ts";
import { validateSubmission } from "../src/review/submit.ts";

const conforms = new Ajv2020({ strict: true }).compile(schema);
const roots: string[] = [];
let scope = Scope.makeUnsafe();
const run = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
const memos = new Map<string, unknown>();
const cache: C.Open["cache"] = {
  load: (id) => Effect.sync(() => memos.get(id)),
  replace: (id, memo) => Effect.sync(() => void memos.set(id, memo)),
  dependents: () => Effect.succeed([]),
};
afterEach(async () => {
  memos.clear();
  await Effect.runPromise(Scope.close(scope, Exit.void));
  scope = Scope.makeUnsafe();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const path = "code.ts";
const line = "export const flag = false;";
const text = "// 😀\r\n" + line + "\n";
const position = { side: "head", path, startLine: 2, endLine: 2 } as const;
const citation: E.CitationSpan = { ...position, startColumn: 21, endColumn: 26, quote: "false" };
const defect: C.Defect = {
  path,
  line: 2,
  column: 21,
  anchor: "false",
  code: "disabled",
  severity: "error",
  message: "Flag disabled",
  observed: "The default is false",
  expected: "The default is true",
  consequence: "New users lose access",
  guidance: "Enable the flag",
};

async function fixture(incomplete = false, code = text) {
  const root = await mkdtemp(join(tmpdir(), "tenet-evidence-"));
  roots.push(root);
  await writeFile(join(root, path), code);
  await writeFile(join(root, "other.ts"), code);
  if (incomplete) {
    await symlink(path, join(root, "alias.ts"));
    await writeFile(join(root, "invalid.ts"), new Uint8Array([255]));
  }
  const policy =
    '---\nid: example\nkind: package\nowner: team\ngoverns: ["code.ts"]\nchecks: {test: [bun, test]}\n---\n## Enabled {#enabled}\n## Test {#test}\n## Other {#other}';
  const overlay = [{ path: ".contracts/example/CONTRACT.md", text: policy }];
  const project = await run(C.openProject({ root, cache, base: null, overlay }, []));
  project.base = project.head;
  const inventory = await run(C.compile(project, "all", "full"));
  const item = inventory.items.find((o) => o.clause === "example#enabled");
  assert(item);
  const investigation = new Investigation(project, item);
  const reviewer = { items: [item], model: "provider/review" };
  const challenger = { items: [item], model: "provider/check" };
  const model = reviewer.model;
  const challengerModel = challenger.model;
  const settingsDigest = E.semanticDigest("settings");
  const context = {
    investigation,
    mechanicalFingerprints: [],
    verifierConfig: { model, challengerModel, effort: "high", settingsDigest },
    promptDigest: E.semanticDigest("skills+policy+tools+v1"),
  };
  const base = { id: item.id, summary: "Disabled by default", citations: [citation] };
  const violation = { ...base, outcome: "violated", defects: [defect] };
  const submit = (raw: unknown) => run(validateSubmission(raw, reviewer, investigation));
  const holds = { ...base, outcome: "holds", defects: [] };
  return { inventory, item, investigation, submit, challenger, context, violation, holds };
}

test("frozen UTF-16 coordinates preserve CRLF and reject forged spans and unsafe files", async () => {
  const { investigation } = await fixture(true);
  const request = { side: citation.side, path };
  const file = await run(readFile({ ...request, startLine: 2 }, investigation));
  expect(file.lines).toEqual([{ line: 2, text: "export const flag = false;" }]);
  const quote = "😀\r\nexport const flag = false";
  const span = { ...citation, startLine: 1, startColumn: 4, quote };
  expect(await run(verifyCitation(span, investigation))).toEqual({ ...span, digest: file.digest });
  const unsafe = [{ path: "alias.ts" }, { path: "invalid.ts" }, { startLine: 3 }];
  for (const edit of [
    ...unsafe,
    { endColumn: 28 },
    { startColumn: 20 },
    { quote: "true" },
    { digest: E.semanticDigest("other") },
    { path: "../code.ts" },
  ]) {
    await expect(run(verifyCitation({ ...citation, ...edit }, investigation))).rejects.toThrow();
  }
  for (const edit of [...unsafe, { startLine: 0 }]) {
    await expect(run(readFile({ ...request, ...edit }, investigation))).rejects.toThrow();
  }
});

test("only assigned semantic IDs with complete cited findings may be submitted once", async () => {
  const { inventory, item, submit, violation } = await fixture();
  const others = inventory.items.filter((o) => o.id !== item.id);
  expect(others.some((o) => o.binding.kind === "declared")).toBe(true);
  expect(others.some((o) => o.binding.kind === "semantic")).toBe(true);
  for (const id of [...others.map((o) => o.id), E.semanticDigest("unknown")])
    await expect(submit({ ...violation, id })).rejects.toThrow();
  for (const defects of [
    [],
    [{ path }],
    [{ ...defect, column: 1 }],
    [{ ...defect, anchor: "missing" }],
    [{ ...defect, guidance: "" }],
  ]) {
    await expect(submit({ ...violation, defects })).rejects.toThrow();
  }
  await expect(
    submit({ ...violation, citations: [{ ...citation, quote: "no" }] }),
  ).rejects.toThrow();
  await expect(submit({ id: item.id, outcome: "unverified", reason: " " })).rejects.toThrow();
  await expect(submit({ ...violation, outcome: "holds" })).rejects.toThrow();
  const proposal = await submit(violation);
  expect(await submit(violation)).toEqual(proposal);
  await expect(submit({ ...violation, summary: "different" })).rejects.toThrow(/duplicate/iu);
});

test("an incomplete negative search cannot establish compliance", async () => {
  const { investigation, submit, holds } = await fixture(true);
  const result = await run(search({ side: "head", term: "missing" }, investigation));
  expect(result.value).toEqual([]);
  expect(result.gaps.length).toBeGreaterThan(0);
  await expect(submit(holds)).rejects.toThrow();
  const uncertain = { id: holds.id, outcome: "unverified", reason: "Incomplete search" } as const;
  expect(await submit(uncertain)).toEqual(uncertain);
});

async function propose(job: Awaited<ReturnType<typeof fixture>>, defects = [defect]) {
  const proposal = await job.submit({ ...job.violation, defects });
  assert(proposal.outcome === "proposed");
  return proposal;
}

for (const outcome of ["refuted", "disputed"]) {
  test(outcome + " never clears the obligation", async () => {
    const job = await fixture();
    const proposal = await propose(job);
    const raw = { id: proposal.id, outcome, reason: "The flag may be overridden" };
    const decision = await run(validateChallenge(raw, job.challenger, job.investigation));
    expect(await run(resolveChallenge(proposal, decision))).toMatchObject({
      outcome: "unverified",
      reason: expect.stringContaining(raw.reason),
    });
  });
}

test("multiline context cannot confirm a different occurrence or a nonexistent column", async () => {
  const job = await fixture(false, line + "\n" + line);
  job.violation.citations = [
    { ...citation, startLine: 1, startColumn: 1, quote: line + "\n" + line.slice(0, 25) },
  ];
  await expect(propose(job, [{ ...defect, line: 1, column: 9000 }])).rejects.toThrow();
  const proposal = await propose(job, [{ ...defect, line: 1 }]);
  const raw = { ...job.violation, outcome: "confirmed" };
  const other = await run(validateChallenge(raw, job.challenger, job.investigation));
  expect((await run(resolveChallenge(proposal, other))).outcome).toBe("unverified");
});

test("the defect anchor starts at the asserted UTF-16 occurrence", async () => {
  const quote = "😀 false false falsehood";
  const job = await fixture(false, "\n" + quote);
  job.violation.citations = [{ ...citation, quote, startColumn: 1, endColumn: quote.length + 1 }];
  for (const column of [5, 16])
    await expect(propose(job, [{ ...defect, column }])).rejects.toThrow();
  const proposal = await propose(job, [{ ...defect, column: 10 }]);
  expect(proposal.citations.at(-1)).toMatchObject({
    startColumn: 10,
    endColumn: 15,
    quote: "false",
  });
});

async function confirmed(scenario?: "partial" | "race") {
  const job = await fixture();
  const { investigation, challenger, violation, item, context } = job;
  const defects = scenario === "partial" ? [defect, { ...defect, code: "second" }] : [defect];
  const proposal = await propose(job, defects);
  if (scenario === "race") {
    expect(await run(lookupProof(item, context))).toBeNull();
    const other = await fixture();
    const clearance = await other.submit(other.holds);
    assert(clearance.outcome === "holds");
    await run(materializeProof(other.item, clearance, other.context));
    expect((await run(lookupProof(other.item, other.context)))?.trace.value.failures).toEqual([]);
  }
  const raw = { ...violation, outcome: "confirmed", summary: "Default prevents access" };
  const assessment = await run(validateChallenge(raw, challenger, investigation));
  const decision = await run(resolveChallenge(proposal, assessment));
  assert(decision.outcome === "violated");
  const proof = await run(materializeProof(item, decision, context));
  return { ...job, proof, decision };
}

test("a concurrent clearance cannot replace a locally confirmed violation", async () => {
  const { proof } = await confirmed("race");
  expect(proof.trace).toMatchObject({ reused: false, value: { failures: [defect] } });
});

test("only confirmed defects survive partial agreement and leave the report incomplete", async () => {
  const { proof } = await confirmed("partial");
  expect(proof.trace.value.failures).toEqual([defect]);
  expect(proof.trace.value.gap).toBeTruthy();
});

test("confirmation and exact cost survive sealing, schema validation and restore", async () => {
  const { proof, inventory, item } = await confirmed();
  const seal = (proof: E.Proof, cost: number) => {
    const result = { id: item.id, outcome: "violated", proof } as const;
    return run(E.seal("R1", inventory, [result], { total_ms: 1 }, "finished", cost));
  };
  const sealed = await seal(proof, 0.303);
  expect(conforms(sealed.report)).toBe(true);
  expect(sealed.report.cost_usd).toBe(0.303);
  expect(sealed.report.coverage.violated).toBe(1);
  const load = (id: C.Obligation["id"]) => Effect.succeed(sealed.objects.get(id));
  expect(await run(E.restore(sealed.bytes, sealed.manifest, load))).toEqual(sealed);
  for (const cost of [-1, NaN, Infinity]) await expect(seal(proof, cost)).rejects.toThrow();
  for (const verifier of ["semantic:bad", "semantic:" + E.semanticDigest("forged")])
    await expect(seal({ ...proof, verifier }, 0)).rejects.toThrow();
  const { trace } = proof;
  const support = trace.value.support;
  assert(support && typeof support === "object" && "challenge" in support);
  const { challenge, ...unconfirmed } = support;
  expect(challenge).toBeDefined();
  const value = { ...trace.value, support: unconfirmed };
  const root = { ...trace.root, hash: E.semanticDigest(value) };
  const forged = { ...proof, trace: { ...trace, value, root } };
  await expect(seal(forged, 0)).rejects.toThrow(/confirmation/iu);
});

test("review decisions cannot be transferred or rewritten before materialization", async () => {
  const { item, investigation, context, submit, holds } = await fixture();
  const { model } = context.verifierConfig;
  const { promptDigest } = context;
  for (const edit of [{ path: "other.ts" }, { side: "base" }]) {
    const other = await run(verifyCitation({ ...citation, ...edit }, investigation));
    await expect(submit({ ...holds, citations: [other] })).rejects.toThrow();
    const support = { citations: [other], model, summary: "OK", promptDigest };
    const raw = { id: item.id, support, failures: [], gap: null };
    await expect(run(E.semanticObservation(raw, item))).rejects.toThrow();
  }
  const extra = { ...citation, path: "other.ts" };
  const citations = [extra, citation];
  const defects = [{ ...defect, path: extra.path }];
  await expect(submit({ ...holds, outcome: "violated", citations, defects })).rejects.toThrow();
  const decision = await submit({ ...holds, citations });
  assert(decision.outcome === "holds");
  const other = new Investigation(investigation.project, item);
  const swapped = { ...context, investigation: other };
  const edited = { ...decision, summary: "replacement" };
  await expect(run(materializeProof(item, decision, swapped))).rejects.toThrow();
  await expect(run(materializeProof(item, edited, context))).rejects.toThrow();
});

test("semantic evidence rejects malformed proof support even with a valid obligation ID", async () => {
  const { item, proof, decision } = await confirmed();
  const { value } = proof.trace;
  const { support } = value;
  assert(support && typeof support === "object" && "challenge" in support);
  for (const change of [
    { model: "sk-credential" },
    { model: "https://user:secret@example.com" },
    { summary: " " },
    { citations: [] },
    { promptDigest: "b3:fake" },
    { extra: true },
    { challenge: { status: "disputed" } },
    { challenge: null },
    { challenge: { ...decision.challenge, defects: [{ ...defect, column: 22 }] } },
  ]) {
    const raw = { ...value, support: { ...support, ...change } };
    await expect(run(E.semanticObservation(raw, item))).rejects.toThrow();
  }
  const wrong = { ...value, id: E.semanticDigest("wrong") };
  await expect(run(E.semanticObservation(wrong, item))).rejects.toThrow();
});
