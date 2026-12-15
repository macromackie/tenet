import { expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import type * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { fingerprint, makeJsonlTracerLayer, type SpanRecord } from "../src/kernel/index.ts";

const file = "src/api.ts";
const clause = "api#cleanup";
const authority = "universal@1#policy-authority";
const timing = { total_ms: 2 };
const policySource: Omit<C.Policy, "digest"> = {
  config: null,
  topology: null,
  packs: [],
  contracts: [
    {
      id: "api",
      owner: "team",
      path: ".contracts/api/CONTRACT.md",
      root: "",
      kind: "package",
      governs: ["src/**"],
      example: null,
      clauses: [{ id: clause, text: "Close each handle.", parents: [], command: null }],
    },
  ],
};
const policy = { ...policySource, digest: fingerprint(policySource) };

function item(cell: C.Cell, subject = file, rule = clause, scope = "file"): C.Obligation {
  const identity = { cell, subject, clause: rule, scope };
  return {
    ...identity,
    id: fingerprint(identity),
    target: subject,
    requirement: fingerprint(rule),
    binding: { kind: "embedded", rule },
  };
}

const a = item("head/head");
const b = item("head/head", "src/other.ts");
const inv: C.Inventory = {
  policy: policy.digest,
  basePolicy: fingerprint("prior"),
  snapshot: fingerprint("head"),
  baseSnapshot: fingerprint("base"),
  items: [a, b],
  emptyReason: null,
  mode: "full",
  scope: "all",
};
const defect: C.Defect = {
  path: file,
  line: 1,
  column: 1,
  anchor: "open()",
  code: "leak",
  severity: "error",
  message: "Handle leaked",
  observed: "Early return",
  expected: "Close the handle",
  consequence: "Leaks a descriptor",
  guidance: "Use finally",
};

function assessment(obligation: C.Obligation, failures: C.Defect[] = []): E.ObligationAssessment {
  const { id, subject, clause } = obligation;
  const value = { id, support: { subject }, failures, gap: null };
  const key = { name: "inspect", version: 1, input: { id } };
  const trace = { value, root: { key, hash: fingerprint(value) }, deps: [], reused: false };
  return {
    id,
    outcome: failures.length ? "violated" : "holds",
    proof: { obligation, verifier: "embedded:" + clause, trace },
  };
}

const violation = assessment(a, [defect]);
const seal = (results: readonly E.ObligationAssessment[]) =>
  E.seal("R1", inv, results, timing, "finished", 0, policy);

function failure<A>(effect: Effect.Effect<A, E.EvidenceError>) {
  return Effect.runSync(Effect.flip(effect))._tag;
}

function malformed<A>(effect: Effect.Effect<A, E.EvidenceError>) {
  expect(failure(effect)).toBe("EvidenceDecodeError");
}

function replay(run: E.Sealed) {
  return E.restore(run.bytes, run.manifest, (key) => Effect.succeed(run.objects.get(key)));
}

test("duplicate or stale assessments cannot hide an omission", () => {
  expect(failure(seal([violation, violation]))).toBe("EvidenceInvalidError");
  expect(failure(seal([assessment({ ...a })]))).toBe("EvidenceSealError");
  const { report, manifest } = Effect.runSync(seal([violation]));
  expect(report.coverage).toMatchObject({ requested: 2, violated: 1, unverified: 1 });
  expect(report.complete).toBe(false);
  expect(failure(E.validateReport({ ...report, complete: true }, manifest))).toBe(
    "EvidenceIntegrityError",
  );
});

test("restoring a report and answering a finding preserve the sealed bytes and policy", () => {
  const run = Effect.runSync(seal([violation, assessment(b)]));
  const copy = run.objects;
  Map.prototype.clear.call(copy);
  expect(Reflect.set(run.manifest.inventory, "items", [])).toBe(false);
  expect(Reflect.set(run.report.coverage, "violated", 0)).toBe(false);
  expect(run.objects.size).toBeGreaterThan(0);
  const restored = Effect.runSync(replay(run));
  expect(Effect.runSync(E.decodeEvidence(E.ReportBytes, run.bytes))).toEqual(run.report);
  expect(Effect.runSync(E.validateReport(run.report, run.manifest))).toEqual(run.report);
  const target = Effect.runSync(E.parseAskTarget("R1/F1"));
  const context = Effect.runSync(E.resolveAskTarget(restored, target));
  const { report } = Effect.runSync(E.deterministicAnswer(context, null));
  expect(report?.original.evidence).toEqual(run.report.findings[0]?.evidence);
  expect(report?.answer).toContain("Close each handle.");
  expect(report).toEqual(Effect.runSync(E.validateAskReport(report)));
  malformed(E.validateAskReport({ ...report, new_checks: ["R2"] }));
  expect(restored).toEqual(run);
});

test("restore validates the header before reads and rechecks every referenced object", () => {
  const run = Effect.runSync(seal([violation]));
  let reads = 0;
  const load = () => Effect.sync(() => ++reads);
  malformed(E.restore("{", run.manifest, load));
  malformed(E.restore(run.bytes, { ...run.manifest, extra: true }, load));
  expect(failure(E.restore(run.bytes + " ", run.manifest, load))).toBe("EvidenceIntegrityError");
  expect(reads).toBe(0);
  for (const key of run.objects.keys()) {
    const objects = new Map(run.objects);
    objects.set(key, {});
    expect(failure(replay({ ...run, objects }))).toMatch(/^Evidence(Decode|Integrity)Error$/);
  }
});

test("strict codecs reject malformed nested evidence and excessive playbook budgets", () => {
  const { report, manifest } = Effect.runSync(seal([violation]));
  const finding = report.findings[0];
  malformed(E.decodeDefect({ ...defect, line: 0 }));
  malformed(E.decodeEvidence(E.Finding, { ...finding, evidence: [] }));
  malformed(E.decodeEvidence(E.ObligationAssessment, { ...violation, extra: true }));
  malformed(E.validateReport({ ...report, timing: { ...timing, other: 1 } }, manifest));
  const entry: E.PlaybookEntry = {
    kind: "timing",
    clause: "timing",
    occurrences: 2,
    paths: [],
    requirement: null,
    evidence: ["R1", "R2"],
    note: "Median",
  };
  const book: E.Playbook = { generatedFromRuns: ["R1", "R2"], entries: [entry], tokens: 100 };
  expect(book).toEqual(Effect.runSync(E.decodeEvidence(E.Playbook, book)));
  malformed(E.decodeEvidence(E.Playbook, { ...book, tokens: 2001 }));
  malformed(E.decodeEvidence(E.Playbook, { ...book, entries: [{ ...entry, grant: true }] }));
});

const semantic: C.Obligation = { ...a, binding: { kind: "semantic" } };
const citation: E.SemanticCitation = {
  side: "head",
  path: file,
  startLine: 1,
  endLine: 1,
  startColumn: 1,
  endColumn: 7,
  quote: "open()",
  digest: fingerprint("open()"),
};
const config = {
  model: "review",
  challengerModel: "challenge",
  effort: "high",
  settingsDigest: fingerprint("settings"),
};
const promptDigest = fingerprint("prompt");
const support = { citations: [citation], model: config.model, summary: "Leak", promptDigest };
const challenge: E.SemanticChallenge = {
  status: "confirmed",
  challengerModel: config.challengerModel,
  summary: "Confirmed leak",
  defects: [defect],
  citations: [citation],
};
const value = { id: a.id, failures: [defect], gap: null, support: { ...support, challenge } };

function semanticSeal(policyDigest = inv.policy) {
  const { id, cell, subject, target, scope, requirement } = semantic;
  const input = {
    obligationId: id,
    cell,
    subject,
    target,
    scope,
    requirement,
    policyDigest,
    mechanicalFingerprints: [],
    promptDigest,
    verifierConfig: config,
  };
  const key = { name: "review.observation", version: 2, input };
  const trace = { value, root: { key, hash: fingerprint(value) }, deps: [], reused: true };
  return Effect.gen(function* () {
    const verifier = yield* E.semanticVerifier(promptDigest, config);
    const proof = { obligation: semantic, verifier, trace };
    const results: E.ObligationAssessment[] = [{ id, outcome: "violated", proof }];
    return yield* E.seal("R1", { ...inv, items: [semantic] }, results, timing, "finished");
  });
}

test("semantic violations require confirmation of the same occurrence and source", () => {
  malformed(E.citationSpan({ ...citation, path: "../api.ts" }));
  malformed(E.semanticVerifier(promptDigest, { ...config, model: "sk-private" }));
  malformed(E.decodeEvidence(E.SemanticCitation, { ...citation, endColumn: 9 }));
  const changed = { ...challenge, citations: [{ ...citation, digest: inv.baseSnapshot }] };
  for (const evidence of [support, { ...support, challenge: changed }]) {
    const result = E.semanticObservation({ ...value, support: evidence }, semantic);
    expect(failure(result)).toBe("EvidenceInvalidError");
  }
  expect(failure(semanticSeal(inv.basePolicy))).toBe("EvidenceInvalidError");
});

test("the offline tracer records semantic verification, sealing, and replay", async () => {
  const spans: SpanRecord[] = [];
  const tracer = makeJsonlTracerLayer((span) => spans.push(span));
  const program = Effect.gen(function* () {
    const sealed = yield* semanticSeal();
    expect((yield* replay(sealed)).report.coverage).toMatchObject({ violated: 1, reused: 1 });
    yield* Effect.flip(semanticSeal(inv.basePolicy));
  });
  await Effect.runPromise(program.pipe(Effect.provide(tracer)));
  const names = spans.filter((s) => s.status === "ok").map((s) => s.name);
  const expected = ["seal", "buildManifest", "restore", "semanticObservation"];
  for (const name of expected) expect(names).toContain("tenet.evidence." + name);
  expect(spans).toContainEqual(
    expect.objectContaining({
      name: "tenet.evidence.seal",
      status: "error",
      errorTag: "EvidenceInvalidError",
    }),
  );
});

function deletion(authorized: boolean) {
  const prior = item("base/head");
  const decision = {
    id: "retire",
    owner: "team",
    replaces: [clause],
    successor: [],
    reason: "Retired",
    from: prior.requirement,
  };
  const change: C.PolicyChange = {
    clause,
    kind: "deleted",
    baseOwner: "team",
    affectedOwners: ["team"],
    successors: [],
    missingProjections: [],
    obsoleteChecks: [],
    lostSubjects: [file],
    baseRequirement: prior.requirement,
    headRequirement: null,
    decision: authorized ? decision : null,
  };
  const requirement = fingerprint({ base: inv.basePolicy, head: inv.policy, change });
  const guard = { ...item("head/head", clause, authority, "policy"), requirement };
  const inventory = { ...inv, items: [prior, guard], policyChanges: [change] };
  return Effect.gen(function* () {
    const results = yield* E.reconcileAuthority(inventory, [
      assessment(prior, [defect]),
      assessment(guard),
    ]);
    const sealed = yield* E.seal("R2", inventory, results, timing, "finished");
    return yield* replay(sealed);
  });
}

test("only an authorized deletion can retire the concealed base policy violation", () => {
  const run = Effect.runSync(deletion(false));
  expect(run.report.findings).toMatchObject([{ clause: authority }]);
  const proof = [...run.objects.values()].find(
    (v) => Schema.is(E.StoredProof)(v) && v.obligation.clause === authority,
  );
  const { trace } = Effect.runSync(E.decodeEvidence(E.StoredProof, proof));
  const evidence = Effect.runSync(E.decodeEvidence(E.AuthorityEvidence, trace.value.support));
  expect(evidence.comparisons[0]?.evidence).toBe(run.manifest.comparisons?.[0]?.evidence[0]);
  malformed(E.decodeEvidence(E.AuthorityEvidence, { ...evidence, comparisons: [{}] }));
  expect(Effect.runSync(deletion(true)).report.coverage).toMatchObject({ holds: 1, violated: 0 });
});
