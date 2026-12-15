import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, type Scope } from "effect";
import * as E from "../src/evidence/index.ts";
import { fingerprint } from "../src/kernel/index.ts";
import { openHistory, openStore, type Store } from "../src/storage/index.ts";

let root: string;
const markdown = () => fs.readFileSync(join(root, ".tenet/playbook.md"), "utf8");
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-graduation-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: (store: Store) => Scenario) {
  test(name, () => {
    const run = Effect.flatMap(openStore(root), (store) => Effect.gen(() => body(store)));
    return Effect.runPromise(Effect.scoped(run));
  });
}

type Case = {
  subject: string;
  kind?: "holds" | "gap" | "reused" | "mechanical" | "disputed" | "unchallenged";
  code?: string;
  revision?: number;
  line?: number;
  secondSite?: boolean;
  snapshot?: string;
};

const clause = "api#enabled";
const policy = fingerprint("policy");
const promptDigest = fingerprint("prompt");
const verifierConfig = {
  model: "reviewer",
  challengerModel: "challenger",
  effort: "high",
  settingsDigest: fingerprint("settings"),
};

function obligation({ subject, kind, revision = 1 }: Case): E.Proof["obligation"] {
  const identity = { clause, subject, scope: "file", cell: "head/head" } as const;
  return {
    ...identity,
    id: fingerprint(identity),
    target: subject,
    requirement: fingerprint([clause, revision]),
    binding: kind === "mechanical" ? { kind: "embedded", rule: "enabled" } : { kind: "semantic" },
  };
}

function citation(path: string, line: number, quote: string): E.SemanticCitation[] {
  return [
    {
      path,
      side: "head",
      quote,
      digest: fingerprint(quote),
      startLine: line,
      endLine: line,
      startColumn: 1,
      endColumn: 1 + quote.length,
    },
  ];
}

function observation({ subject: path, kind, code = "disabled", line = 1, secondSite }: Case) {
  const quote = kind === "holds" ? "true" : "false";
  const citations = citation(path, line, quote);
  const defect: E.Defect = {
    path,
    code,
    anchor: quote,
    line,
    column: 1,
    severity: "error",
    message: "Disabled flag",
    observed: "False",
    expected: "True",
    consequence: "Lost access",
    guidance: "Enable it",
  };
  const failures: E.Defect[] = kind === "holds" ? [] : [defect];
  if (secondSite && citations[0]) {
    const anchor = "off()";
    failures.push({ ...defect, anchor, line: line + 1 });
    citations.push({ ...citations[0], quote: anchor, startLine: line + 1, endLine: line + 1 });
  }
  const gap = kind === "gap" ? "Unresolved disagreement" : null;
  const model = verifierConfig.model;
  const support: E.SemanticSupport = {
    model,
    summary: "Default is " + quote,
    citations,
    promptDigest,
  };
  if (failures.length && kind !== "unchallenged") {
    const challenge: E.SemanticChallenge = {
      status: "confirmed",
      challengerModel: verifierConfig.challengerModel,
      summary: "Confirmed disabled flag",
      citations,
      defects: failures,
    };
    return { failures, support: { ...support, challenge }, gap };
  }
  return { failures, support, gap };
}

type Item = E.Proof["obligation"];
function assessment(item: Item, example: Case, semantic: string): E.ObligationAssessment {
  const { id, cell, subject, target, scope, requirement } = item;
  if (example.kind === "disputed") return { id, outcome: "unverified", reason: "Disputed" };
  const value = { id, ...observation(example) };
  const input = {
    obligationId: id,
    cell,
    subject,
    target,
    scope,
    requirement,
    policyDigest: policy,
    mechanicalFingerprints: [],
    promptDigest,
    verifierConfig,
  };
  const key = { name: "review.observation", version: 2, input };
  const root = { key, hash: fingerprint(value) };
  const trace = { value, root, deps: [], reused: example.kind === "reused" };
  const verifier = example.kind === "mechanical" ? "embedded:enabled" : semantic;
  const outcome = example.kind === "holds" ? "holds" : "violated";
  return { id, outcome, proof: { obligation: item, verifier, trace } };
}

const seal = Effect.fnUntraced(function* (run: string, ...examples: Case[]) {
  const semantic = yield* E.semanticVerifier(promptDigest, verifierConfig);
  const cases = examples.map((example) => ({ item: obligation(example), example }));
  const inventory: E.Manifest["inventory"] = {
    policy,
    basePolicy: policy,
    snapshot: fingerprint(examples[0]?.snapshot ?? "unchanged"),
    baseSnapshot: fingerprint("base"),
    mode: "full",
    scope: "changed",
    items: cases.map((c) => c.item),
    emptyReason: null,
  };
  const results = cases.map(({ item, example }) => assessment(item, example, semantic));
  return yield* E.seal(run, inventory, results, { total_ms: 1 }, "finished");
});

const a = { subject: "a.ts" };
const b = { subject: "b.ts" };
const c = { subject: "c.ts" };
const pair = { ...a, secondSite: true };

check("line shifts do not count as independent occurrences", function* (store) {
  yield* store.publish(yield* seal("R1", a, b));
  yield* store.publish(yield* seal("R2", a));
  yield* store.publish(yield* seal("R3", { ...a, line: 5 }));
  expect(yield* store.readGraduations()).toEqual([]);
});

check("a new snapshot expires unexamined sites", function* (store) {
  yield* store.publish(yield* seal("R1", pair, b));
  expect(yield* store.readGraduations()).toHaveLength(1);
  yield* store.publish(yield* seal("R2", { ...c, snapshot: "changed", kind: "holds" }));
  expect(yield* store.readGraduations()).toEqual([]);
});

check("three confirmations across two subjects produce cited advice", function* (store) {
  const history = yield* openHistory(root);
  const first = yield* seal("R1", b);
  const second = yield* seal("R2", pair);
  yield* store.publish(first);
  expect(yield* history.readGraduations()).toEqual([]);
  yield* store.publish(second);
  const proposals = yield* history.readGraduations();

  expect(proposals).toHaveLength(1);
  const [proposal] = proposals;
  if (!proposal) return yield* Effect.die("Missing proposal");
  const findings = [...first.report.findings, ...second.report.findings];
  expect(proposal).toMatchObject({
    clause,
    mechanism: "disabled",
    occurrences: 3,
    subjects: ["a.ts", "b.ts"],
    requirement: obligation(a).requirement,
  });
  expect([...proposal.evidence].sort()).toEqual(
    [...new Set(findings.flatMap((f) => f.evidence))].sort(),
  );
  const book = yield* store.readPlaybook();
  expect(book.graduations).toEqual(proposals);
  expect(markdown()).toContain(proposal.proposal);
  expect(book.tokens).toBe(Buffer.byteLength(markdown(), "utf8"));
  expect(book.tokens).toBeLessThanOrEqual(2_000);
  fs.writeFileSync(join(root, ".tenet/playbook.md"), "Invented proposal");
  expect(yield* store.readGraduations()).toEqual(proposals);
  yield* store.gc({ runs: 1, bytes: Infinity });
  expect(yield* store.readGraduations()).toEqual([]);
  expect(fs.existsSync(join(root, ".tenet/playbook.md"))).toBe(false);
});

check("one subject cannot qualify and different causal codes stay separate", function* (store) {
  for (const run of ["R1", "R2", "R3"]) yield* store.publish(yield* seal(run, a));
  yield* store.publish(yield* seal("R4", { ...b, code: "hidden" }));
  expect(yield* store.readGraduations()).toEqual([]);
});

check("reused, disputed and mechanical proofs cannot qualify", function* (store) {
  yield* store.publish(yield* seal("R1", a, b));
  const kinds = ["reused", "reused", "gap", "disputed", "mechanical"] as const;
  for (const [i, kind] of kinds.entries()) {
    yield* store.publish(yield* seal("extra" + i, { ...a, kind }));
  }
  expect(yield* store.readGraduations()).toEqual([]);
  expect(
    (yield* Effect.flip(seal("unchallenged", { ...a, kind: "unchallenged" }))).message,
  ).toMatch(/confirmation/i);
});

check("a verified correction expires only that subject's earlier occurrences", function* (store) {
  yield* store.publish(yield* seal("R1", pair));
  yield* store.publish(yield* seal("R2", b));
  const [proposal] = yield* store.readGraduations();
  if (!proposal) return yield* Effect.die("Missing proposal");
  yield* store.publish(yield* seal("R3", { ...a, kind: "holds" }));
  expect(yield* store.readGraduations()).toEqual([]);
  expect(markdown()).not.toContain(proposal.proposal);
  yield* store.publish(yield* seal("R4", a));
  expect(yield* store.readGraduations()).toEqual([]);
  yield* store.publish(yield* seal("R5", c));
  expect((yield* store.readGraduations())[0]?.occurrences).toBe(3);
});

check("requirement changes expire sites even without a new proof", function* (store) {
  yield* store.publish(yield* seal("R1", a, b, { subject: "c.ts" }));
  expect(yield* store.readGraduations()).toHaveLength(1);
  yield* store.publish(yield* seal("R2", { ...a, kind: "disputed", revision: 2 }));
  expect(yield* store.readGraduations()).toEqual([]);
  yield* store.publish(yield* seal("R3", a));
  expect(yield* store.readGraduations()).toEqual([]);
});

check("a damaged run cannot support graduation or hide intact confirmations", function* (store) {
  yield* store.publish(yield* seal("R1", a, b));
  yield* store.publish(yield* seal("R2", c));
  fs.appendFileSync(join(root, ".tenet/runs/R2/report.json"), " ");
  expect(yield* store.readGraduations()).toEqual([]);
  yield* store.publish(yield* seal("R3", c));
  expect((yield* store.readGraduations())[0]?.occurrences).toBe(3);
});

check("the oldest confirmation expires when it leaves the twenty-run window", function* (store) {
  yield* store.publish(yield* seal("R1", a));
  yield* store.publish(yield* seal("R2", b, c));
  for (let i = 3; i <= 20; i++)
    yield* store.publish(yield* seal("R" + i, { ...b, kind: "reused" }));
  expect((yield* store.readGraduations())[0]?.occurrences).toBe(3);
  yield* store.publish(yield* seal("R21", { ...b, kind: "reused" }));
  expect(yield* store.readGraduations()).toEqual([]);
});

check("the file fits whole proposals and history retains all candidates", function* (store) {
  const examples = Array.from({ length: 30 }, (...[, i]) => ({
    subject: "設定📚/" + i + ".ts",
    code: "無効" + Math.floor(i / 3),
  }));
  yield* store.publish(yield* seal("R1", ...examples));
  const all = yield* store.readGraduations();
  expect(all).toHaveLength(10);
  const book = yield* store.readPlaybook();
  const shown = book.graduations ?? [];
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.length).toBeLessThan(all.length);
  const text = markdown();
  for (const entry of shown) expect(text).toContain(entry.proposal);
  expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(2_000);
  expect(book.tokens).toBe(Buffer.byteLength(text, "utf8"));
});

check("long paths fit as examples without losing the full subjects in history", function* (store) {
  const prefix = "資料📚/".repeat(90);
  const subjects = ["a.ts", "b.ts", "c.ts"].map((file) => prefix + file);
  yield* store.publish(yield* seal("R1", ...subjects.map((subject) => ({ subject }))));
  const proposals = yield* store.readGraduations();
  expect(proposals[0]?.subjects).toEqual(subjects);
  expect((yield* store.readPlaybook()).graduations).toEqual(proposals);
  expect(Buffer.byteLength(markdown(), "utf8")).toBeLessThanOrEqual(2_000);
});
