import { Effect } from "effect";
import { fingerprint, type Snapshot } from "../snapshot/index.ts";
import { governed, type View } from "../contracts/index.ts";
import { at, start, operationName } from "./hotspots.ts";
import { CriterionId, mapping, rubric, type RubricTask } from "./rubric.ts";
import {
  evidencePacket,
  eligibleSubject,
  type Packet,
  type Site,
  type Subject,
} from "./rubric-evidence.ts";
import type { Campaign } from "./campaigns.ts";

export const previousSampler = fingerprint([
  "tenet.rubric-sampler/2",
  {
    ...mapping,
    collision: ["extension-locality"],
    "runtime-cycle": ["capability-boundary"],
    automation: ["automation-purpose"],
  },
  CriterionId.literals,
]);
export const sampler = fingerprint(["tenet.rubric-sampler/3", mapping, CriterionId.literals]);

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
      peers: peer.locations,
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
  view?: View,
) {
  const risks = opportunities(campaigns, inventory);
  const samples = select(risks, inventory);
  const packets: Packet[] = [];
  for (const { selected } of samples)
    if (selected) {
      const input = view ? { ...selected, locations: yield* locate(view, selected) } : selected;
      packets.push(yield* evidencePacket(snapshot, input));
    }
  return {
    rubric,
    sampler,
    samples: samples.map((x) => x.record),
    packets,
    tasks: packets.flatMap(tasksFor),
  };
});
export type RubricPlan = Effect.Success<ReturnType<typeof rubricPlan>>;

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

const policySites = Effect.fnUntraced(function* (view: View, s: Subject) {
  const { graph } = view;
  const result: Site[] = [];
  const doc = view.policy.contracts.find((d) => d.id === s.subject);
  if (!doc) return result;
  const clause = doc.clauses[0];
  if (!clause) return result;
  const range = ({ startLine, endLine }: { startLine: number; endLine: number }) => {
    const row = doc.source.split("\n")[endLine - 1] ?? "";
    return { path: doc.path, line: startLine, column: 1, endLine, endColumn: row.length + 1 };
  };
  result.push({ ...range(clause.range), role: "subject" });
  for (const shared of doc.shared) result.push({ ...range(shared), role: "clause" });
  const matches = governed(doc);
  for (const { path } of s.locations.filter(
    (l) => !l.path.endsWith("CONTRACT.md") && matches(l.path),
  )) {
    const file = (yield* graph.linked(path)).value;
    if (file?.role?.role !== "production") continue;
    const fn = file.complexity[0];
    if (fn) result.push({ ...at({ path, ...fn }), role: "production" });
  }
  return result;
});

const lifecycleSites = Effect.fnUntraced(function* (
  graph: View["graph"],
  path: string,
  subject: string,
) {
  const result: Site[] = [];
  const op = (yield* graph.lifecycle(path)).value.find((op) => operationName(op) === subject);
  if (!op) return result;
  result.push({ ...at(op.location), role: "subject" });
  for (const site of op.lifecycle)
    if (site.kind === "acquire-release" || site.kind === "finalizer")
      result.push({ ...at(site.location), role: "production" });
  return result;
});

const locate = Effect.fnUntraced(function* (
  view: View,
  s: Subject,
): Effect.fn.Return<Site[], import("../graph/index.ts").GraphError> {
  const { graph } = view;
  const path = s.locations[0]?.path;
  const result: Site[] = [];
  if (!path) return result;
  if (s.criterion === "policy-relevance") return yield* policySites(view, s);
  if (["durable-test", "test-resilience"].includes(s.criterion)) return yield* assertions(graph, s);
  if (s.criterion === "lifecycle-owner") return yield* lifecycleSites(graph, path, s.subject);
  if (!["decision-owner", "capability-boundary"].includes(s.criterion)) return result;
  result.push(
    ...s.locations.filter((l) => l.path === path).map((l) => ({ ...l, role: "subject" as const })),
  );
  const name = s.criterion === "decision-owner" ? s.subject.slice(path.length + 1) : null;
  result.push(...(yield* consumers(graph, path, name)));
  return result;
});

const consumers = Effect.fnUntraced(function* (
  graph: View["graph"],
  path: string,
  name: string | null,
) {
  const sites: Site[] = [];
  for (const caller of (yield* graph.reverse(path)).value) {
    const edges = (yield* graph.imports(caller)).value.filter(
      (e) => e.to === path && !e.typeOnly && !e.erased,
    );
    if (!edges.length) continue;
    const usages = (yield* graph.typescriptFacts(caller)).value?.moduleUsage.imports;
    const used = usages?.find(
      (i) =>
        edges.some((e) => e.specifier === i.specifier) &&
        !i.typeOnly &&
        (name ? i.names.includes(name) : i.names.length),
    );
    const site = usages ? used : edges[0];
    if (site) sites.push({ ...at(site), role: "consumer" });
    if (sites.length >= 16) break;
  }
  return sites;
});

const assertions = Effect.fnUntraced(function* (graph: View["graph"], s: Subject) {
  const sites: Site[] = [];
  for (const path of new Set(s.locations.map((l) => l.path))) {
    if ((yield* graph.role(path)).value.role === "production") {
      sites.push({ ...start(path), role: "production" });
      continue;
    }
    const tests = (yield* graph.testFacts(path)).value;
    const found = tests.filter((t) => !t.suite && !t.control).flatMap((t) => t.assertions);
    const matched = found.filter((a) =>
      s.locations.some((l) => l.path === path && l.line === a.at.line && l.column === a.at.column),
    );
    const target = matched[0] ?? found[0];
    if (!target) continue;
    sites.push({ ...at(target.at), role: path === s.subject ? "subject" : "test" });
    const neighbor = matched.find((a) => a !== target && a.identity === target.identity);
    if (neighbor) sites.push({ ...at(neighbor.at), role: "test" });
  }
  return sites;
});
