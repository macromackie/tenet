import { Effect, Schema as S } from "effect";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { bytes, type Verifier } from "./identity.ts";
import { decode, problem } from "./errors.ts";
import { criteria, CriterionResult, Judgment, rubric } from "./rubric.ts";
import { previousSampler, sampler, tasksFor, type RubricPlan } from "./rubric-plan.ts";
import { Judgment as Outcome } from "./assessment.ts";
import { Packet } from "./rubric-evidence.ts";
import { tierAudit, type RubricReason } from "./rubric-audit.ts";
import { Score, score, maintenanceScore, settle } from "./score.ts";
import type { Assess, RunStoreShape } from "./ports.ts";

const receipt = S.Struct({
  schema: S.Literal("tenet.maintenance/1"),
  rubric: Digest,
  sampler: Digest,
  snapshot: Digest,
  policy: Digest,
  history: S.NullOr(Digest),
  verifier: Digest,
  cohort: Digest,
  tasks: S.Array(Digest).check(S.isUnique(), S.isMaxLength(16)),
  results: S.Array(CriterionResult).check(S.isMaxLength(8)),
  score: Score,
});

function cohort(r: Pick<typeof receipt.Type, "rubric" | "sampler" | "policy" | "verifier">) {
  return fingerprint(["whole-tree/1", r.rubric, r.sampler, r.policy, r.verifier]);
}

function consistent(r: typeof receipt.Type) {
  const judgments = r.results.flatMap((x) => x.judgments);
  return (
    new Set(r.results.map((x) => x.criterion)).size === r.results.length &&
    new Set(judgments).size === judgments.length &&
    r.tasks.length === 2 * r.results.length &&
    r.cohort === cohort(r) &&
    fingerprint(r.score) ===
      fingerprint(r.sampler === sampler ? maintenanceScore(r.results) : score(r.results)) &&
    r.results.every(
      (x) => x.reason !== "Disputed" || (x.value === null && x.judgments.length === 2),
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
    fingerprint(plan.tasks) === fingerprint(plan.packets.flatMap(tasksFor))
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
    const task = plan.tasks.find((t) => t.id === j.task);
    const packet = plan.packets.find((p) => fingerprint(p) === task?.packet);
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
    const tasks = tasksFor(packet);
    const votes = tasks.map((t) => answers.get(t.id)).map(committed);
    const settled = settle(votes[0]?.answer, votes[1]?.answer);
    const sample = plan.samples.find((s) => s.criterion === criterion);
    const selection = selected(sample);
    const [fast, decision] = tasks.map((task) =>
      tierAudit({
        task,
        packet,
        verifier: inputs.verifier,
        result: answers.get(task.id),
        disputed: settled.reason === "Disputed",
        fallback: Packet.missing(packet).length ? "missing-evidence" : fallback,
      }),
    );
    const audit = { rubric, sampler, selection, packet: fingerprint(packet), fast, decision };
    const reason = settled.value === 0 ? criteria[criterion].action : settled.reason;
    return {
      criterion,
      subject,
      audit,
      value: settled.value,
      reason,
      judgments: votes.flatMap((j) => (j ? [fingerprint(j)] : [])),
    };
  });
  const binding = { ...inputs, verifier: fingerprint(inputs.verifier), rubric, sampler };
  const receipt = yield* decodeReceipt({
    schema: "tenet.maintenance/1",
    ...binding,
    cohort: cohort(binding),
    tasks: plan.tasks.map((t) => t.id),
    results,
    score: maintenanceScore(results),
  });
  return { receipt, judgments: [...answers.values()].filter((j) => "answer" in j) };
});

const storePlan = Effect.fn("tenet.check.rubric.store")(function* (
  store: Pick<RunStoreShape, "put">,
  plan: RubricPlan,
) {
  const objects: Digest[] = [];
  for (const value of plan.packets) {
    const digest = yield* store.put(bytes(value));
    if (digest !== fingerprint(value)) return yield* problem("Rubric packet digest mismatch");
    objects.push(digest);
  }
  for (const { id, ...task } of plan.tasks) {
    const digest = yield* store.put(bytes(task));
    if (digest !== id) return yield* problem("Rubric task digest mismatch");
    objects.push(id);
  }
  objects.push(yield* store.put(bytes(plan.samples)));
  return objects;
});

export const storeMaintenance = Effect.fn("tenet.check.maintenance.store")(function* (
  store: Pick<RunStoreShape, "put">,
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
    const id = yield* store.put(bytes(value));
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
  const { trend } = comparison(current, newestFirst);
  if (!trend || current.sampler === sampler || current.sampler === previousSampler) return trend;
  const { run, seal, matched, entrants, departures, unresolved } = trend;
  return { run, seal, matched, entrants, departures, unresolved };
}

type Availability = NonNullable<
  import("./maintenance-report.ts").MaintenanceReport["trendAvailability"]
>;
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
