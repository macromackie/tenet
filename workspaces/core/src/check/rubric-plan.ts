import { Effect } from "effect";
import { fingerprint, type Digest, type Snapshot } from "../snapshot/index.ts";
import { CriterionId, rubric, type RubricTask } from "./rubric.ts";
import { evidencePacket, type Packet, type Subject } from "./rubric-evidence.ts";
import type { Campaign, CampaignKind } from "./campaigns.ts";
import { bytes } from "./identity.ts";
import { problem } from "./errors.ts";
import type { RunStoreShape } from "./ports.ts";

const mapping = {
  "failure-ownership": ["decision-owner"],
  lifecycle: ["lifecycle-owner"],
  collision: ["extension-locality"],
  capability: ["capability-boundary"],
  "test-curation": ["durable-test", "test-resilience"],
  automation: ["automation-purpose"],
  policy: ["policy-relevance"],
} satisfies Record<CampaignKind, CriterionId[]>;
export const sampler = fingerprint(["tenet.rubric-sampler/1", mapping, CriterionId.literals]);

function opportunities(campaigns: readonly Campaign[]): Subject[] {
  return campaigns.flatMap((c) =>
    mapping[c.kind].map((criterion) => ({
      criterion,
      subject: c.subject,
      locations: c.locations,
      counterevidence: c.counterevidence,
      facts: c.signals.map(
        (s) => s.metric + " = " + s.value + (s.denominator === null ? "" : "/" + s.denominator),
      ),
    })),
  );
}

function choose(criterion: CriterionId, flagged: Subject[], inventory: readonly Subject[]) {
  const pool = new Map<string, Subject>();
  for (const item of [...flagged, ...inventory]) {
    if (item.criterion !== criterion) continue;
    const prior = pool.get(item.subject);
    if (!prior) pool.set(item.subject, item);
    else
      pool.set(item.subject, {
        ...item,
        locations: [...prior.locations, ...item.locations],
        facts: [...prior.facts, ...item.facts],
        counterevidence: [...prior.counterevidence, ...item.counterevidence],
      });
  }
  const risks = new Set(flagged.filter((s) => s.criterion === criterion).map((s) => s.subject));
  const population = [...pool.keys()].sort();
  const controls = population.filter((s) => !risks.has(s));
  const poolOrder = population.filter((s) => risks.has(s));
  const preferControl = CriterionId.literals.indexOf(criterion) % 2 === 1;
  const subject = (preferControl ? controls[0] : poolOrder[0]) ?? population[0] ?? null;
  const record = {
    criterion,
    population,
    subject,
    control: subject !== null && !risks.has(subject),
    exclusions: population.filter((s) => s !== subject),
  };
  return { record, selected: subject ? pool.get(subject) : undefined };
}

export function tasksFor(evidence: Packet): RubricTask[] {
  const { criterion, subject } = evidence;
  const packet = fingerprint(evidence);
  return (["fast", "decision"] as const).map((tier) => {
    const descriptor = { criterion, subject, packet, tier };
    return { ...descriptor, id: fingerprint(descriptor) };
  });
}

export const rubricPlan = Effect.fn("tenet.check.rubric.plan")(function* (
  snapshot: Snapshot,
  inventory: readonly Subject[],
  campaigns: readonly Campaign[] = [],
) {
  const risks = opportunities(campaigns);
  const samples = CriterionId.literals.map((id) => choose(id, risks, inventory));
  const packets: Packet[] = [];
  for (const { selected } of samples)
    if (selected) packets.push(yield* evidencePacket(snapshot, selected));
  return {
    rubric,
    sampler,
    samples: samples.map((x) => x.record),
    packets,
    tasks: packets.flatMap(tasksFor),
  };
});
export type RubricPlan = Effect.Success<ReturnType<typeof rubricPlan>>;

export const storePlan = Effect.fn("tenet.check.rubric.store")(function* (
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
