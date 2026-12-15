import { expect, test } from "bun:test";
import { Effect } from "effect";
import Ajv2020 from "ajv/dist/2020.js";
import schema from "../schemas/ask.schema.json";
import type * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { fingerprint } from "../src/kernel/index.ts";

const valid = new Ajv2020({ strict: true }).compile(schema);
const clause = "engineering#module-dag";
const packClause = "universal@1#module-dag";
const parent = "architecture#ownership";
const requirement = "Use the public entry for imports.";
const packText = "Only declared edges are allowed.";
const parentText = "Give each module one owner.";
const command: C.Argv = ["check-dag"];

function contract(id: string, entry: C.Clause): C.Contract {
  return {
    id,
    path: `.contracts/${id}/CONTRACT.md`,
    root: "",
    owner: "team",
    kind: "package",
    governs: ["*.ts"],
    example: null,
    clauses: [entry],
  };
}

function policy(): C.Policy {
  const pack: C.Standard = {
    id: "universal@1",
    digest: fingerprint("implementation"),
    rules: [
      { clause: packClause, text: packText, scope: "repository", domain: "repository", tool: null },
    ],
  };
  const source = {
    config: null,
    topology: null,
    packs: [pack],
    contracts: [
      contract("architecture", { id: parent, text: parentText, parents: [], command: null }),
      contract("engineering", { id: clause, text: requirement, parents: [parent], command }),
    ],
  };
  return { ...source, digest: fingerprint(source) };
}

function obligation(cell: C.Cell, pack = false): C.Obligation {
  const identity = {
    cell,
    clause: pack ? packClause : clause,
    subject: pack ? "." : "api.ts",
    scope: pack ? "repository" : "file",
  };
  return {
    ...identity,
    id: fingerprint(identity),
    target: identity.subject,
    requirement: fingerprint(pack ? packText : requirement),
    binding: pack ? { kind: "embedded", rule: packClause } : { kind: "declared", command },
  };
}

const item = obligation("head/head");
const pack = obligation("head/head", true);
const inventory: C.Inventory = {
  snapshot: fingerprint("head code"),
  baseSnapshot: fingerprint("base code"),
  policy: policy().digest,
  basePolicy: fingerprint("old policy"),
  scope: "all",
  mode: "mechanical",
  items: [item, pack],
  emptyReason: null,
};
const defect: C.Defect = {
  path: "api.ts",
  line: 4,
  column: 2,
  anchor: "private.ts",
  code: "import",
  severity: "error",
  message: "Private import",
  observed: "Imports a private helper",
  expected: "Call the public API",
  consequence: "The caller depends on private state",
  guidance: "Export the helper through index.ts",
};

function assess(obligation: C.Obligation, holds = false): E.ObligationAssessment {
  const { id, subject, binding } = obligation;
  const value = { id, failures: holds ? [] : [defect], support: { subject }, gap: null };
  const verifier = binding.kind === "embedded" ? "embedded:" + packClause : "declared:" + clause;
  const key = { name: verifier, version: 1, input: { id } };
  const trace = { value, root: { key, hash: fingerprint(value) }, deps: [], reused: false };
  return { id, outcome: holds ? "holds" : "violated", proof: { obligation, verifier, trace } };
}

function seal(items = inventory.items, source?: C.Policy, holds = false) {
  const results = items.map((i) => assess(i, holds));
  return E.seal("R42", { ...inventory, items }, results, { total_ms: 3 }, "finished", 1, source);
}

const resolve = Effect.fnUntraced(function* (run: E.Sealed, raw: string) {
  return yield* E.resolveAskTarget(run, yield* E.parseAskTarget(raw));
});

function* rejects(work: Effect.Effect<unknown, E.EvidenceError>) {
  expect(yield* Effect.flip(work)).toBeInstanceOf(Error);
}

function check(name: string, body: () => Generator<Effect.Effect<unknown, unknown>, void, never>) {
  test(name, () => Effect.runPromise(Effect.gen(body)));
}

function* checked(report: E.AskReport | null) {
  if (!report) throw new Error("Missing finding-backed answer");
  expect(valid(report), JSON.stringify(valid.errors)).toBe(true);
  expect(yield* E.validateAskReport(report)).toEqual(report);
  expect(report.new_checks).toEqual([]);
  return report;
}

check("finding, run and policy targets resolve on older seals without policy text", function* () {
  const { bytes, manifest, objects } = yield* seal();
  const run = yield* E.restore(bytes, manifest, (key) => Effect.succeed(objects.get(key)));
  expect(yield* E.parseAskTarget("R42/F1")).toEqual({ kind: "finding", run: "R42", finding: "F1" });
  expect(yield* E.parseAskTarget("R42")).toEqual({ kind: "run", run: "R42" });
  const target = { kind: "clause", contract: "engineering" } as const;
  expect(yield* E.parseAskTarget(clause)).toEqual({ ...target, clause: "module-dag" });
  expect(yield* E.parseAskTarget("engineering")).toEqual({ ...target, clause: null });
  for (const raw of ["R42/F1", "R42", clause, "engineering", packClause]) {
    const context = yield* resolve(run, raw);
    const isPack = raw === packClause;
    const id = isPack ? "F2" : "F1";
    const expected = isPack ? pack.id : item.id;
    if (context.row?.outcome !== "violated") throw new Error("Missing linked violation");
    expect(context.row.id).toBe(expected);
    expect(context.proofs[0]?.obligation.id).toBe(expected);
    expect(context.coverage.violated).toBe(raw === "R42" ? 2 : 1);
    expect(context.findings).toHaveLength(context.coverage.violated);
    const { report, text } = yield* E.deterministicAnswer(context, null);
    expect((yield* checked(report)).original).toEqual({
      run: "R42",
      snapshot: inventory.snapshot,
      finding: id,
      clause: isPack ? packClause : clause,
      evidence: context.row.evidence,
    });
    expect(text).toContain("unavailable");
    expect(text).not.toContain(inventory.baseSnapshot);
  }
});

check("restored policy includes parents and pack rules without mutating history", function* () {
  const source = policy();
  const run = yield* seal(inventory.items, source);
  const before = structuredClone(run);
  const stored = source.contracts[1]?.clauses[0];
  if (!stored) throw new Error("Missing clause");
  expect(Reflect.set(stored, "text", "New policy")).toBe(true);
  const restored = yield* E.restore(run.bytes, JSON.parse(JSON.stringify(run.manifest)), (key) =>
    Effect.succeed(JSON.parse(JSON.stringify(run.objects.get(key)))),
  );
  expect(restored).toEqual(before);
  const question = "Could I move the helper into kernel instead?";
  const context = yield* resolve(restored, "R42/F1");
  const { report, text } = yield* E.deterministicAnswer(context, question);
  const answer = yield* checked(report);
  expect(answer.question).toBe(question);
  expect(answer.answer).toBe(text);
  expect(text).toMatch(/alternatives.*unverified/iu);
  expect(text).toMatch(/advisory/iu);
  for (const recorded of [
    inventory.snapshot,
    requirement,
    parent,
    parentText,
    ".contracts/engineering/CONTRACT.md",
    defect.observed,
    defect.expected,
    defect.consequence,
    defect.guidance,
    ...answer.original.evidence,
  ])
    expect(text).toContain(recorded);
  expect(text).not.toContain(packText);
  const rule = yield* E.deterministicAnswer(yield* resolve(restored, packClause), null);
  expect((yield* checked(rule.report)).answer).toContain(packText);
  expect(restored).toEqual(before);
  expect(run).toEqual(before);
  yield* rejects(seal(inventory.items, source));
});

check("a head policy cannot speak for a base policy on head code", function* () {
  const context = yield* resolve(yield* seal([obligation("base/head")], policy()), clause);
  const { report } = yield* E.deterministicAnswer(context, null);
  const { answer } = yield* checked(report);
  expect(answer).toContain("unavailable");
  expect(answer).not.toContain(requirement);
  expect(answer).not.toContain(inventory.baseSnapshot);
});

check("clean and uncovered targets have explicit text summaries and no JSON anchor", function* () {
  for (const [run, raw] of [
    [yield* seal([item], policy(), true), "R42"],
    [yield* seal(), "engine"],
  ] as const) {
    const context = yield* resolve(run, raw);
    expect(context.finding).toBeNull();
    const { report, text } = yield* E.deterministicAnswer(context, null);
    expect(report).toBeNull();
    expect(text).toContain(raw === "R42" ? "1 passed" : "No coverage");
    expect(text).not.toContain("F0");
    yield* rejects(E.buildAskReport({ context, question: "Why?", answer: "Because" }));
  }
});

check(
  "answers reject fabricated targets, links, reports, proofs and policy references",
  function* () {
    const run = yield* seal(inventory.items, policy());
    for (const raw of ["", "R42/F0", "R42/F3", "R42/", "R43", "R43/F1", "a#", "#x", "a#b#c"]) {
      yield* rejects(resolve(run, raw));
    }
    const { report, bytes, manifest, objects } = run;
    const forged = { ...run, report: { ...report, findings: [] } };
    yield* rejects(resolve(forged, "R42"));
    const links = { ...manifest.links, F1: pack.id };
    yield* rejects(resolve({ ...run, manifest: { ...manifest, links } }, "R42/F1"));
    for (const key of objects.keys()) {
      const corrupt = new Map(objects);
      corrupt.set(key, {});
      yield* rejects(resolve({ ...run, objects: corrupt }, "R42"));
      yield* rejects(E.restore(bytes, manifest, (k) => Effect.succeed(corrupt.get(k))));
    }
    const stripped = { ...manifest };
    delete stripped.policyExcerpt;
    yield* rejects(E.restore(bytes, stripped, (k) => Effect.succeed(objects.get(k))));
  },
);

check("only a verified context supplies identity and both schema objects are closed", function* () {
  const context = yield* resolve(yield* seal(), "R42/F1");
  const input = {
    context,
    question: "Why?",
    answer: "Private import",
    recommendations: ["Use API"],
    decisions: [],
  };
  const report = yield* checked(yield* E.buildAskReport(input));
  const { original } = report;
  const fake = { ...context, finding: null };
  yield* rejects(E.buildAskReport({ ...input, context: fake }));
  if (!context.finding) throw new Error("Missing finding");
  expect(Reflect.set(context.finding, "id", "F999")).toBe(true);
  yield* rejects(E.buildAskReport(input));
  const invalid = [
    { cost_usd: 1 },
    { schema: "other" },
    { question: "" },
    { answer: "" },
    { recommendations: [""] },
    { decisions: [2] },
    { new_checks: ["R43"] },
    ...[
      { extra: true },
      { finding: "" },
      { evidence: [] },
      { evidence: ["a", "a"] },
      { evidence: [""] },
    ].map((change) => ({ original: { ...original, ...change } })),
  ];
  for (const change of invalid) {
    const raw = { ...report, ...change };
    expect(valid(raw)).toBe(false);
    yield* rejects(E.validateAskReport(raw));
  }
  for (const field of [...schema.required, ...schema.properties.original.required]) {
    const raw = structuredClone(report);
    Reflect.deleteProperty(Object.hasOwn(raw, field) ? raw : raw.original, field);
    expect(valid(raw)).toBe(false);
    yield* rejects(E.validateAskReport(raw));
  }
});
