import { test, expect } from "bun:test";
import { Effect, Exit, Schema as S } from "effect";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { duplicate, mailSubject, votes, writeMail, writeTests } from "./mail-rubric.ts";
import { fixture, verifier } from "./driver.ts";
import { capture, fingerprint } from "../../src/snapshot/index.ts";
import * as rubric from "../../src/check/maintenance/criteria.ts";
import { start } from "../../src/check/maintenance/hotspots.ts";
import { rubricPlan } from "../../src/check/maintenance/rubric-plan.ts";
import {
  counterpart,
  evidencePacket,
  type Subject,
} from "../../src/check/maintenance/rubric-evidence.ts";
import {
  maintenance,
  compareMaintenance,
  comparison,
  decodeReceipt,
} from "../../src/check/maintenance/maintenance-receipt.ts";
import { score, settle } from "../../src/check/maintenance/score.ts";
import { validateSpan } from "../../src/check/index.ts";
import { Campaign } from "../../src/check/maintenance/campaigns.ts";

const { decodeAnswer, decodeJudgment, decodeResult, decodeTask, CriterionId } = rubric;
const digest = fingerprint("fixture");
const evidence = {
  kind: "judgment",
  value: 1,
  refs: ["a"],
  reason: "The guard `if(sent)return 0` prevents duplicate deliveries.",
  counterexample: "A retry through `send(true)` reports zero.",
} as const;
const judgment = { task: digest, entry: 1, conversation: 1, submission: 1, answer: evidence };
const subject = "src/mail.ts";
const criterion = "decision-owner";
const task = { id: digest, subject, criterion };
test("strict binary decoders reject ambiguous votes, extra authority and repeated support", () => {
  const invalid: Effect.Effect<unknown, unknown>[] = [
    ...[-1, 0.5, 2, "1", true].map((value) => decodeAnswer({ ...evidence, value })),
    decodeAnswer({ ...evidence, refs: ["a", "a"] }),
    decodeAnswer({ ...evidence, refs: [] }),
    ...["positive evidence", "failed guarantee", digest].map((reason) =>
      decodeAnswer({ ...evidence, reason }),
    ),
    ...["a plausible failure...", "!!!", digest].map((counterexample) =>
      decodeAnswer({ ...evidence, counterexample }),
    ),
    decodeAnswer({ ...evidence, value: 0, counterexample: " " }),
    decodeAnswer({ ...evidence, reason: "a".repeat(2049) }),
    decodeAnswer({ kind: "gap", reason: "No data", value: 1 }),
    decodeJudgment({ ...judgment, answer: { ...evidence, criterion } }),
    decodeJudgment({ ...judgment, submission: 1.1 }),
    decodeTask({ ...task, subject: "" }),
    decodeTask({ ...task, model: "chosen" }),
  ];
  for (const check of invalid)
    expect(Exit.isFailure(Effect.runSyncExit(Effect.asVoid(check)))).toBeTrue();
  expect(Effect.runSync(decodeAnswer(evidence))).toEqual(evidence);
  expect(Effect.runSync(decodeJudgment(judgment))).toEqual(judgment);
});
test("an unresolved vote never raises the lower bound or publishes a point estimate", () => {
  const zero = { kind: "judgment", value: 0 } as const;
  const met = settle(evidence);
  const missed = settle(zero);
  const gap = settle({ kind: "gap" });
  expect(settle()).toEqual(gap);
  const votes = [...Array.from({ length: 6 }, () => met), missed];
  expect(score([...votes, gap])).toEqual({
    planned: 8,
    decided: 7,
    met: 6,
    missed: 1,
    gaps: 1,
    basisPoints: null,
    lowerBasisPoints: 7500,
    upperBasisPoints: 8750,
  });
  expect(score([missed, met, met]).basisPoints).toBe(6667);
  expect(score([])).toMatchObject({
    basisPoints: null,
    lowerBasisPoints: null,
    upperBasisPoints: null,
  });
});
function inventory(criterion: rubric.CriterionId, name = subject): Subject {
  return {
    criterion,
    subject: name,
    facts: ["one sender"],
    counterevidence: ["other callers may exist"],
    locations: [
      start(subject),
      { ...start(".contracts/mail/CONTRACT.md"), role: counterpart[criterion] },
    ],
  };
}
test.concurrent("UTF-16 excerpts stop before a split surrogate and withhold credentials and invalid spans", async () => {
  const first = "x".repeat(1535) + "🚲";
  const contents = first + '\nconst apiKey = "private-key"\n🚲ok';
  using repo = fixture((root) => writeFileSync(join(root, subject), contents));
  const snapshot = (await Effect.runPromise(capture(repo.root, null))).head;
  const locations = [
    [1, 1, 1538],
    [2, 1, 20],
    [3, 2, 5],
    [3, 1, 5],
    [4, 1, 4],
  ].map(([line = 1, column = 1, endColumn = 1]) => ({
    path: subject,
    line,
    column,
    endLine: line,
    endColumn,
  }));
  const packet = await Effect.runPromise(
    evidencePacket(snapshot, {
      ...inventory(criterion),
      locations,
      facts: ["Bearer abcde123456", "two consumers"],
    }),
  );
  expect(packet.withheld).toBe(4);
  expect(packet.excerpts.map((e) => e.quote)).toEqual([first.slice(0, 1535), "🚲ok"]);
  expect(packet.facts).toEqual(["two consumers"]);
  expect(JSON.stringify(packet)).not.toContain("private-key");
  for (const e of packet.excerpts)
    expect(validateSpan(Buffer.from(contents), e.location, e.quote)).toBeTrue();
});
test.concurrent("sampling is deterministic with controls, recorded exclusions and one task per packet", async () => {
  using repo = fixture();
  const snapshot = (await Effect.runPromise(capture(repo.root, null))).head;
  const population = CriterionId.literals.flatMap((id) => [inventory(id, "a"), inventory(id, "b")]);
  const risk = S.decodeUnknownSync(Campaign)({
    id: digest,
    kind: "lifecycle",
    subject: "a",
    signals: [],
    counterevidence: [],
    locations: [],
    invariant: "Close resources",
    recommendation: "Use scopes",
    completion: "No leaks",
  });
  const plan = await Effect.runPromise(rubricPlan(snapshot, population, [risk]));
  expect(plan).toEqual(await Effect.runPromise(rubricPlan(snapshot, population.reverse(), [risk])));
  expect(plan.samples.find((s) => s.criterion === "lifecycle-owner")).toMatchObject({
    control: false,
    population: ["a", "b"],
    subject: "a",
    matchedControl: "b",
    exclusions: ["b"],
  });
  expect(new Set(plan.tasks.map((t) => t.id)).size).toBe(8);
  expect(plan.tasks.map((t) => t.id)).toEqual(plan.packets.map((p) => fingerprint(p)));
});
function expectSingleJudgment(resolved: rubric.CriterionResult | undefined) {
  if (!resolved) throw Error("Missing judgment");
  expect(resolved).toMatchObject({
    reason: rubric.criteria[criterion].action,
    audit: { judge: { rationale: duplicate.reason, counterexample: duplicate.counterexample } },
  });
  expect(Effect.runSync(decodeResult(resolved))).toEqual(resolved);
  for (const extra of [{ judgments: [digest, digest] }, { value: "0" }, { judgment: null }]) {
    const result = Effect.runSyncExit(decodeResult({ ...resolved, ...extra }));
    expect(Exit.isFailure(result)).toBeTrue();
  }
}
const origin = { scope: "all" as const, verified: true, seal: digest, run: "R1" };
test.concurrent("only compatible verified whole-tree samples contribute matched pairs to a trend", async () => {
  using repo = fixture((root) => {
    writeMail(join(root, "src"), true);
    writeTests(join(root, "src"));
  });
  const snapshot = (await Effect.runPromise(capture(repo.root, null))).head;
  const inputs = { snapshot: snapshot.id, policy: digest, history: null, verifier };
  const stable = [mailSubject(criterion, "src"), mailSubject("durable-test", "src")];
  const sample = (subject: string) =>
    rubricPlan(snapshot, [...stable, { ...mailSubject("policy-relevance", "src"), subject }]);
  const old = await Effect.runPromise(sample("old"));
  const next = await Effect.runPromise(sample("new"));
  const previous = Effect.runSync(maintenance(inputs, old, votes(old))).receipt;
  const judgments = votes(next);
  const partial = judgments.filter((j) => j.entry !== 2);
  const current = Effect.runSync(maintenance(inputs, next, partial)).receipt;
  expectSingleJudgment(current.results[0]);
  const prior = { ...origin, receipt: previous };
  const other = Effect.runSync(
    maintenance(
      { ...inputs, verifier: { ...verifier, skills: fingerprint("edit") } },
      old,
      votes(old),
    ),
  );
  const ignored = [
    { ...prior, verified: false },
    { ...prior, scope: "changed" as const },
    { ...prior, receipt: other.receipt },
  ];
  expect(compareMaintenance(current, ignored)).toBeNull();
  const trend = compareMaintenance(current, [...ignored, prior]);
  expect(trend?.matched).toEqual([{ criterion, subject, before: 0, after: 0 }]);
  expect(trend?.entrants).toEqual([{ criterion: "policy-relevance", subject: "new" }]);
  expect(trend?.departures).toEqual([{ criterion: "policy-relevance", subject: "old" }]);
  expect(trend?.unresolved).toEqual([
    { criterion: "durable-test", subject: "src/retry.test.ts", before: 1, after: null },
  ]);
  expect(
    Exit.isFailure(Effect.runSyncExit(decodeReceipt({ ...current, score: previous.score }))),
  ).toBeTrue();
  expect(
    Exit.isFailure(Effect.runSyncExit(maintenance(inputs, next, [...judgments, ...judgments]))),
  ).toBeTrue();
});
test.concurrent("risk order survives lexical inversions and matched controls respect owner, role and size", async () => {
  using repo = fixture();
  const snapshot = (await Effect.runPromise(capture(repo.root, null))).head;
  const risks = ["z", "a"].map((subject) =>
    S.decodeUnknownSync(Campaign)({
      id: fingerprint(subject),
      kind: "test-curation",
      subject,
      signals: [],
      counterevidence: [],
      locations: [],
      invariant: "Keep coverage",
      recommendation: "Check overlap",
      completion: "Distinct guarantees",
    }),
  );
  const controls = ["z", "a", "wrong-role", "wrong-owner", "large", "near"].flatMap((name) =>
    (["durable-test", "test-resilience"] as const).map((id) => ({
      ...inventory(id, name),
      profile: {
        role: name === "wrong-role" ? "production" : "test",
        owner: name === "wrong-owner" ? "other" : "local",
        size: name === "large" ? 900 : name === "near" ? 101 : 100,
      },
    })),
  );
  const plan = await Effect.runPromise(rubricPlan(snapshot, controls, risks));
  expect(plan.samples.filter((s) => s.subject).map((s) => s.subject)).toEqual(["z", "a"]);
  const sample = plan.samples.find((s) => s.subject === "z");
  expect(sample?.matchedControl).toBe("near");
  expect(sample?.rationale).toBeTruthy();
  expect(sample?.exclusions).toContain("a");
});
test.concurrent("comparison availability distinguishes absent, incompatible, unverifiable and undecided audits", async () => {
  using repo = fixture();
  const snapshot = (await Effect.runPromise(capture(repo.root, null))).head;
  const plan = await Effect.runPromise(rubricPlan(snapshot, [inventory(criterion)]));
  const inputs = { snapshot: snapshot.id, policy: digest, history: null, verifier };
  const { receipt } = Effect.runSync(maintenance(inputs, plan, []));
  const prior = { ...origin, receipt };
  expect(comparison(receipt, []).trendAvailability.reason).toBe("no-prior-run");
  expect(comparison(receipt, [{ ...prior, verified: false }]).trendAvailability.reason).toBe(
    "unavailable-receipt",
  );
  const old = { ...receipt, sampler: fingerprint("earlier") };
  old.cohort = fingerprint(["whole-tree/1", old.rubric, old.sampler, old.policy, old.verifier]);
  expect(comparison(receipt, [{ ...prior, receipt: old }]).trendAvailability.reason).toBe(
    "incompatible-sampler",
  );
  expect(comparison(receipt, [prior]).trend).toMatchObject({
    available: false,
    reason: "no-decided-subjects",
    run: "R1",
  });
  const none = await Effect.runPromise(rubricPlan(snapshot, []));
  const empty = Effect.runSync(maintenance(inputs, none, [])).receipt;
  expect(comparison(empty, [{ ...origin, receipt: empty }])).toEqual({
    trend: null,
    trendAvailability: { available: false, reason: "no-decided-subjects" },
  });
});
