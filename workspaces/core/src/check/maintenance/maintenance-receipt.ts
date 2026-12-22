import type { MaintenanceReport } from "./maintenance-report.ts";
import { Schema as S, Effect } from "effect";
import { Digest, fingerprint, jsonBytes } from "../../snapshot/index.ts";
import type { Verifier } from "../evidence/verifier.ts";
import { decode, problem, type CheckError } from "../evidence/check-errors.ts";
import { criteria, CriterionResult, Judgment, rubric } from "./criteria.ts";
import { sampler, taskFor, type RubricPlan } from "./rubric-plan.ts";
import { Judgment as Outcome, type Assess } from "./assessment.ts";
import { Packet } from "./rubric-grounding.ts";
import { judgeAudit } from "./judge-receipt.ts";
import type { RubricReason } from "./rubric-audit.ts";
import { Score, maintenanceScore, settle } from "./score.ts";

type ReceiptStore = { put(data: Uint8Array): Effect.Effect<Digest, CheckError> };
export function auditDigest(
  receipt: { history: Digest | null; rubric: Digest; sampler: Digest; tasks: readonly Digest[] },
  samples: Digest,
) {
  const { history, rubric, sampler, tasks } = receipt;
  return fingerprint(["audit/1", history, rubric, sampler, samples, tasks]);
}

const receipt = S.Struct({
  schema: S.Literal("tenet.maintenance/2"),
  rubric: Digest,
  sampler: Digest,
  snapshot: Digest,
  policy: Digest,
  history: S.NullOr(Digest),
  verifier: Digest,
  cohort: Digest,
  tasks: S.Array(Digest).check(S.isUnique(), S.isMaxLength(8)),
  results: S.Array(CriterionResult).check(S.isMaxLength(8)),
  score: Score,
});

function cohort(r: Pick<typeof receipt.Type, "rubric" | "sampler" | "policy" | "verifier">) {
  return fingerprint(["whole-tree/1", r.rubric, r.sampler, r.policy, r.verifier]);
}

function consistent(r: typeof receipt.Type) {
  const judgments = r.results.flatMap((x) => x.judgment ?? []);
  return (
    new Set(r.results.map((x) => x.criterion)).size === r.results.length &&
    new Set(judgments).size === judgments.length &&
    r.tasks.length === r.results.length &&
    r.cohort === cohort(r) &&
    fingerprint(r.score) === fingerprint(maintenanceScore(r.results)) &&
    r.results.every(
      (x, i) =>
        x.audit.packet === r.tasks[i] &&
        x.audit.judge.task === x.audit.packet &&
        x.value === ("value" in x.audit.judge ? x.audit.judge.value : null),
    )
  );
}

function compatible(r: typeof receipt.Type) {
  return r.rubric === rubric && r.sampler === sampler;
}
export const MaintenanceReceipt = Object.assign(receipt.check(S.makeFilter(consistent)), {
  compatible,
});
export type MaintenanceReceipt = typeof MaintenanceReceipt.Type;
export const decodeReceipt = (raw: unknown) => decode(MaintenanceReceipt, raw);

type Inputs = {
  snapshot: Digest;
  policy: Digest;
  history: Digest | null;
  verifier: Verifier;
};

function validatePlan(plan: RubricPlan, snapshot: Digest) {
  if (plan.sampler !== sampler || plan.rubric !== rubric) return false;
  if (plan.packets.some((p) => p.snapshot !== snapshot || p.rubric !== rubric)) return false;
  const subjects = plan.samples
    .filter((s) => s.subject !== null)
    .map((s) => [s.criterion, s.subject]);
  return (
    fingerprint(subjects) === fingerprint(plan.packets.map((p) => [p.criterion, p.subject])) &&
    fingerprint(plan.tasks) === fingerprint(plan.packets.map(taskFor))
  );
}

function qualifyVote({ packet, j }: { packet: Packet; j: Extract<Outcome, { answer: unknown }> }) {
  if (j.rejection && j.answer.kind !== "gap") return;
  const vote = { ...j, ...Packet.qualify(packet, j.answer) };
  return S.is(Judgment)(vote) ? vote : undefined;
}
const validated = Effect.fnUntraced(function* (plan: RubricPlan, raw: readonly unknown[]) {
  const answers = new Map<Digest, Outcome>();
  const conversations = new Set<number>();
  const submissions = new Set<number>();
  const entries = new Set<number>();
  for (const item of raw) {
    const j = yield* decode(Outcome, item);
    const packet = plan.packets.find((p) => fingerprint(p) === j.task);
    if (!packet || answers.has(j.task)) return yield* problem("Unexpected or repeated rubric task");
    if (!("answer" in j)) {
      answers.set(j.task, j);
      continue;
    }
    if (conversations.has(j.conversation) || submissions.has(j.submission) || entries.has(j.entry))
      return yield* problem("Repeated rubric judgment");
    const vote = qualifyVote({ packet, j });
    if (!vote) return yield* problem("Invalid rubric judgment");
    conversations.add(j.conversation);
    submissions.add(j.submission);
    entries.add(j.entry);
    answers.set(j.task, vote);
  }
  return answers;
});

function selected(sample: RubricPlan["samples"][number] | undefined) {
  return { rank: sample?.rank || null, matchedControl: sample?.matchedControl ?? null };
}

function committed(j: Outcome | undefined) {
  return j && "answer" in j ? j : undefined;
}

export const maintenance = Effect.fn("tenet.check.maintenance")(function* (
  inputs: Inputs,
  plan: RubricPlan,
  judgments: readonly unknown[],
  fallback: RubricReason = "no-provider",
) {
  if (!validatePlan(plan, inputs.snapshot)) return yield* problem("Incompatible rubric plan");
  const answers = yield* validated(plan, judgments);
  const results = plan.packets.map((packet) => {
    const { criterion, subject } = packet;
    const task = taskFor(packet);
    const result = answers.get(task.id);
    const judgment = committed(result);
    const settled = settle(judgment?.answer);
    const selection = selected(plan.samples.find((s) => s.criterion === criterion));
    const judge = judgeAudit({
      task,
      packet,
      verifier: inputs.verifier,
      result,
      fallback: Packet.missing(packet).length ? "missing-evidence" : fallback,
    });
    const audit = { rubric, sampler, selection, packet: task.id, judge };
    const reason = settled.value === 0 ? criteria[criterion].action : settled.reason;
    return {
      criterion,
      subject,
      audit,
      value: settled.value,
      reason,
      judgment: judgment ? fingerprint(judgment) : null,
    };
  });
  const binding = { ...inputs, verifier: fingerprint(inputs.verifier), rubric, sampler };
  const receipt = yield* decodeReceipt({
    schema: "tenet.maintenance/2",
    ...binding,
    cohort: cohort(binding),
    tasks: plan.tasks.map((t) => t.id),
    results,
    score: maintenanceScore(results),
  });
  return { receipt, judgments: [...answers.values()].filter((j) => "answer" in j) };
});

const storePlan = Effect.fn("tenet.check.rubric.store")(function* (
  store: ReceiptStore,
  plan: RubricPlan,
) {
  const objects: Digest[] = [];
  for (const value of plan.packets) {
    const digest = yield* store.put(jsonBytes(value));
    if (digest !== fingerprint(value)) return yield* problem("Rubric packet digest mismatch");
    objects.push(digest);
  }
  objects.push(yield* store.put(jsonBytes(plan.samples)));
  return objects;
});

export const storeMaintenance = Effect.fn("tenet.check.maintenance.store")(function* (
  store: ReceiptStore,
  plan: RubricPlan,
  inputs: Inputs,
  assess?: Assess,
  fallback?: RubricReason,
) {
  if (!validatePlan(plan, inputs.snapshot)) return yield* problem("Incompatible rubric plan");
  const objects = yield* storePlan(store, plan);
  const judgments = assess && plan.tasks.length ? yield* assess(plan.tasks) : [];
  const assessment = yield* maintenance(inputs, plan, judgments, fallback);
  for (const value of [...assessment.judgments, inputs.verifier, assessment.receipt]) {
    const id = yield* store.put(jsonBytes(value));
    if (id !== fingerprint(value)) return yield* problem("Maintenance object mismatch");
    objects.push(id);
  }
  return { ...assessment, digest: fingerprint(assessment.receipt), objects };
});

type Prior = {
  scope: "all" | "changed";
  verified: boolean;
  run: string;
  seal: Digest;
  receipt: MaintenanceReceipt;
};
function key(r: CriterionResult) {
  return JSON.stringify([r.criterion, r.subject]);
}

function compare(current: MaintenanceReceipt, prior: Prior) {
  const before = new Map(prior.receipt.results.map((r) => [key(r), r]));
  const matched = [],
    entrants = [],
    unresolved = [];
  for (const result of current.results) {
    const { criterion, subject, value } = result;
    const previous = before.get(key(result));
    if (!previous) {
      entrants.push({ criterion, subject });
      continue;
    }
    before.delete(key(result));
    const pair = { criterion, subject, before: previous.value, after: value };
    if (value === null || previous.value === null) unresolved.push(pair);
    else matched.push(pair);
  }
  const departures = [...before.values()].map(({ criterion, subject }) => ({ criterion, subject }));
  const available = matched.length > 0;
  const decided = current.score.decided && prior.receipt.score.decided;
  const reason: NonNullable<Availability["reason"]> = decided
    ? "no-matched-subjects"
    : "no-decided-subjects";
  return {
    run: prior.run,
    seal: prior.seal,
    matched,
    entrants,
    departures,
    unresolved,
    available,
    reason: available ? null : reason,
  };
}

// Storage revalidates a sealed comparison against the original report shape.
export function compareMaintenance(current: MaintenanceReceipt, newestFirst: readonly Prior[]) {
  return comparison(current, newestFirst).trend;
}

type Availability = NonNullable<MaintenanceReport["trendAvailability"]>;
export function unavailable(reason: NonNullable<Availability["reason"]>) {
  return { trend: null, trendAvailability: { available: false, reason } };
}

export function comparison(current: MaintenanceReceipt, newestFirst: readonly Prior[]) {
  if (!S.is(MaintenanceReceipt)(current)) return unavailable("unavailable-receipt");
  const baseline = newestFirst.find(
    (p) =>
      p.scope === "all" &&
      p.verified &&
      p.receipt.cohort === current.cohort &&
      S.is(MaintenanceReceipt)(p.receipt),
  );
  if (baseline) {
    // A comparison link pins the previous archive. Two empty samples need no baseline.
    if (!current.results.length && !baseline.receipt.results.length)
      return unavailable("no-decided-subjects");
    const trend = compare(current, baseline);
    return { trend, trendAvailability: { available: trend.available, reason: trend.reason } };
  }
  const prior = newestFirst.find((p) => p.scope === "all");
  if (!prior) return unavailable("no-prior-run");
  if (!prior.verified || !S.is(MaintenanceReceipt)(prior.receipt))
    return unavailable("unavailable-receipt");
  if (prior.receipt.sampler !== current.sampler) return unavailable("incompatible-sampler");
  return unavailable("incompatible-cohort");
}
