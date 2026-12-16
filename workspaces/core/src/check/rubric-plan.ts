import { Effect } from "effect";
import { fingerprint, type Digest, type Snapshot } from "../snapshot/index.ts";
import { CriterionId, rubric, type RubricTask } from "./rubric.ts";
import { evidencePacket, eligibleSubject, type Packet, type Subject } from "./rubric-evidence.ts";
import type { Campaign, CampaignKind } from "./campaigns.ts";
import { bytes } from "./identity.ts";
import { problem } from "./errors.ts";
import type { RunStoreShape } from "./ports.ts";

const mapping = {
  "failure-ownership": ["decision-owner"],
  lifecycle: ["lifecycle-owner"],
  collision: ["extension-locality"],
  "runtime-cycle": ["capability-boundary"],
  capability: ["capability-boundary"],
  "test-curation": ["durable-test", "test-resilience"],
  automation: ["automation-purpose"],
  policy: ["policy-relevance"],
} satisfies Record<CampaignKind, CriterionId[]>;
export const sampler = fingerprint(["tenet.rubric-sampler/2", mapping, CriterionId.literals]);

function opportunities(campaigns: readonly Campaign[], inventory: readonly Subject[]): Subject[] {
  const profiles = new Map(inventory.map((s) => [s.locations[0]?.path, s.profile]));
  return campaigns.flatMap((c) =>
    mapping[c.kind].map((criterion) => ({
      criterion,
      subject: c.subject,
      ...profileFor(c, profiles),
      locations: c.locations,
      counterevidence: c.counterevidence,
      facts: c.signals.map(
        (s) => s.metric + " = " + s.value + (s.denominator === null ? "" : "/" + s.denominator),
      ),
    })),
  );
}

function profileFor(c: Campaign, profiles: ReadonlyMap<string | undefined, Subject["profile"]>) {
  const profile = profiles.get(c.locations[0]?.path);
  return profile ? { profile } : {};
}

function populationFor(criterion: CriterionId, flagged: Subject[], inventory: readonly Subject[]) {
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
  const risks = [
    ...new Set(flagged.filter((s) => s.criterion === criterion).map((s) => s.subject)),
  ];
  const flaggedNames = new Set(risks);
  const controls = [...pool.keys()].filter((s) => !flaggedNames.has(s)).sort();
  return { criterion, pool, risks, controls };
}
type Population = ReturnType<typeof populationFor>;

function closest({ pool, criterion }: Population, controls: string[], reference?: string) {
  const target = reference ? pool.get(reference)?.profile : undefined;
  const sizes = controls.flatMap((s) => pool.get(s)?.profile?.size ?? []).sort((a, b) => a - b);
  const size = target?.size ?? sizes[Math.floor(sizes.length / 2)] ?? 0;
  const candidates = controls.map((subject) => {
    const profile = pool.get(subject)?.profile;
    const role = Number(!!target && target.role !== profile?.role);
    const owner = Number(!!target && target.owner !== profile?.owner);
    const distance = Math.abs((profile?.size ?? 0) - size);
    return { subject, role, owner, distance, tie: fingerprint([sampler, criterion, subject]) };
  });
  return candidates.sort(
    (a, b) =>
      a.role - b.role || a.owner - b.owner || a.distance - b.distance || (a.tie < b.tie ? -1 : 1),
  )[0]?.subject;
}

function decision(group: Population, used: Set<string>) {
  const { risks, controls } = group;
  const eligible = risks.filter(eligibleSubject);
  const unused = (s: string) => !used.has(s);
  const risk = eligible.find(unused);
  const candidates = controls.filter(eligibleSubject);
  const free = candidates.filter(unused);
  const match = closest(group, free.length ? free : candidates, risk ?? eligible[0]);
  const subject = risk ?? (free.length ? match : eligible[0]) ?? match ?? null;
  return { subject, match, hasRisk: eligible.length > 0 };
}

function choose(group: Population, used: Set<string>) {
  const { criterion, pool, risks, controls } = group;
  const population = [...risks, ...controls];
  const { subject, match, hasRisk } = decision(group, used);
  const rank = risks.indexOf(subject ?? "") + 1;
  const control = subject !== null && rank === 0;
  const matchedControl = control ? null : (match ?? null);
  const rationale = explain(subject, control, hasRisk, used);
  if (subject) used.add(subject);
  const record = {
    criterion,
    population,
    subject,
    control,
    rationale,
    matchedControl,
    rank,
    exclusions: population.filter((s) => s !== subject),
    ineligible: population.filter((s) => !eligibleSubject(s)),
    previouslySampled: population.filter((s) => s !== subject && used.has(s)),
  };
  const selected = subject ? pool.get(subject) : undefined;
  const peer = matchedControl ? pool.get(matchedControl) : undefined;
  if (!selected || !peer) return { record, selected };
  return {
    record,
    selected: {
      ...selected,
      locations: [...selected.locations.slice(0, 6), ...peer.locations.slice(0, 2)],
      counterevidence: [
        ...selected.counterevidence,
        "Compare with the control " + peer.subject + " before judging this subject.",
      ],
    },
  };
}

function select(risks: Subject[], inventory: readonly Subject[]) {
  const groups = CriterionId.literals.map((id) => populationFor(id, risks, inventory));
  const used = new Set<string>();
  // Reserve campaign subjects before controls can consume them.
  const choices = new Map(
    groups
      .toSorted((a, b) => Number(!a.risks.length) - Number(!b.risks.length))
      .map((g) => [g.criterion, choose(g, used)]),
  );
  return CriterionId.literals.flatMap((id) => choices.get(id) ?? []);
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
  const risks = opportunities(campaigns, inventory);
  const samples = select(risks, inventory);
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

function explain(subject: string | null, control: boolean, hasRisk: boolean, used: Set<string>) {
  let rationale = "No eligible subjects";
  if (subject) {
    rationale = control
      ? "Deterministic control near the population median size"
      : "Highest-ranked eligible risk";
    if (control && hasRisk) rationale = "Control matched to an already sampled risk";
    if (used.has(subject)) rationale += " (no unused alternative)";
  }
  return rationale;
}
