import { Schema as S } from "effect";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { Location } from "../tools/index.ts";
import type { Cochange } from "./cochange.ts";

export const CampaignKind = S.Literals([
  "failure-ownership",
  "runtime-cycle",
  "lifecycle",
  "collision",
  "capability",
  "test-curation",
  "automation",
  "policy",
]);
export type CampaignKind = typeof CampaignKind.Type;
export const Signal = S.Struct({
  metric: S.NonEmptyString,
  value: S.Finite,
  denominator: S.NullOr(S.Finite.check(S.isGreaterThan(0))),
});
export type Signal = typeof Signal.Type;
const Edge = S.Struct({
  from: S.NonEmptyString,
  to: S.NonEmptyString,
  location: Location,
  target: S.NonEmptyString,
});
const Cycle = S.Struct({
  members: S.Array(S.NonEmptyString),
  witness: S.Array(S.NonEmptyString),
  edges: S.Array(Edge),
  cut: Edge,
  consumers: S.Array(S.NonEmptyString),
  entryPoints: S.Array(S.NonEmptyString),
});
export const Campaign = S.Struct({
  id: Digest,
  kind: CampaignKind,
  cycle: S.optionalKey(Cycle),
  subject: S.NonEmptyString,
  locations: S.Array(Location),
  signals: S.Array(Signal),
  invariant: S.NonEmptyString,
  recommendation: S.NonEmptyString,
  counterevidence: S.Array(S.NonEmptyString),
  completion: S.NonEmptyString,
});
export type Campaign = typeof Campaign.Type;

export type Candidate = Omit<Campaign, "id"> & {
  owner: string;
  cause: string;
  consequence: boolean;
  families: readonly string[];
  exposure: number;
  persistence: number;
  severity: number;
};

function order(a: string, b: string) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function compare(a: Candidate, b: Candidate) {
  return (
    Number(b.consequence) - Number(a.consequence) ||
    new Set(b.families).size - new Set(a.families).size ||
    b.exposure - a.exposure ||
    b.persistence - a.persistence ||
    b.severity - a.severity ||
    order(a.subject, b.subject) ||
    order(a.kind, b.kind) ||
    order(a.owner, b.owner) ||
    order(a.cause, b.cause) ||
    order(fingerprint(a), fingerprint(b))
  );
}

function unique<T extends Location | Signal>(values: readonly T[]) {
  const items = new Map(values.map((x) => [fingerprint(x), x]));
  return [...items.entries()].sort(([a], [b]) => order(a, b)).map(([, value]) => value);
}

function merge(a: Candidate, b: Candidate): Candidate {
  return {
    ...a,
    locations: unique([...a.locations, ...b.locations]),
    signals: unique([...a.signals, ...b.signals]),
    families: [...new Set([...a.families, ...b.families])].sort(),
    counterevidence: [...new Set([...a.counterevidence, ...b.counterevidence])].sort(),
    exposure: Math.max(a.exposure, b.exposure),
    persistence: Math.max(a.persistence, b.persistence),
    severity: a.kind === b.kind ? Math.max(a.severity, b.severity) : a.severity,
  };
}

function campaign(c: Candidate): Campaign {
  const {
    kind,
    subject,
    locations,
    signals,
    invariant,
    recommendation,
    counterevidence,
    completion,
  } = c;
  return {
    id: fingerprint(["campaign/1", c.owner, c.cause]),
    ...(c.cycle ? { cycle: c.cycle } : {}),
    kind,
    subject,
    locations,
    signals,
    invariant,
    recommendation,
    counterevidence,
    completion,
  };
}

// Compare severity by position among peers, since the underlying measurements use different units.
function relativeSeverity(candidates: Iterable<Candidate>) {
  const result: Candidate[] = [];
  for (const group of Map.groupBy(candidates, (c) => c.kind).values()) {
    const levels = [...new Set(group.map((c) => c.severity))].sort((a, b) => b - a);
    const ranks = new Map(levels.map((v, i) => [v, -i]));
    for (const item of group) result.push({ ...item, severity: ranks.get(item.severity) ?? 0 });
  }
  return result;
}

export function rankCampaigns(candidates: readonly Candidate[]) {
  const groups = new Map<string, Candidate>();
  for (const item of relativeSeverity(candidates).sort(compare)) {
    const key = fingerprint([item.owner, item.cause]);
    const current = groups.get(key);
    groups.set(key, current ? merge(current, item) : item);
  }
  const ranked = [...groups.values()].sort(compare).map(campaign);
  return { candidateCount: ranked.length, top: diverse(ranked), ranked };
}

function diverse(ranked: Campaign[]) {
  const selected = new Set<Campaign>();
  const kinds = new Set<CampaignKind>();
  for (const item of ranked) {
    if (kinds.has(item.kind) || [...selected].some((s) => s.subject === item.subject)) continue;
    kinds.add(item.kind);
    selected.add(item);
    if (selected.size === 5) break;
  }
  for (const item of ranked) {
    if (selected.size === 5) break;
    if (![...selected].some((s) => s.subject === item.subject)) selected.add(item);
  }
  for (const item of ranked) {
    if (selected.size === 5) break;
    selected.add(item);
  }
  return ranked.filter((c) => selected.has(c));
}

function location(path: string) {
  return { path, line: 1, column: 1, endLine: 1, endColumn: 1 };
}

function metric(metric: string, value: number, denominator: number | null = null) {
  return { metric, value, denominator };
}

function collision(risk: Cochange["risks"][number], history: Cochange): Candidate {
  const neighbor = risk.coupling
    .filter((x) => x.support >= 2)
    .sort((a, b) => b.coupling - a.coupling || b.support - a.support)[0];
  const signals = [
    metric("touches", risk.touches, history.eligibleCommits),
    metric("broad commits", history.broadCommits, history.eligibleCommits),
    metric("collision pairs", risk.collisionPairs),
    metric("fan-in", risk.fanIn),
    metric("fan-out", risk.fanOut),
    metric("exports", risk.exports),
    metric("branches", risk.branches),
  ];
  const locations = [location(risk.path)];
  if (neighbor) {
    signals.push(metric("coupled changes from " + neighbor.path, neighbor.shared, neighbor.total));
    locations.push(location(neighbor.path));
  }
  const counterevidence = [
    "A central catalog can legitimately assemble features. Co-change alone cannot establish a merge conflict.",
  ];
  if (history.partial) counterevidence.push("Only part of the requested history was available.");
  return {
    kind: "collision",
    owner: risk.path,
    cause: "shared-registration",
    subject: risk.path,
    signals,
    locations,
    counterevidence,
    invariant: "Keep one authoritative catalog of registrations.",
    recommendation:
      "Move feature decisions from the shared registry to the owners of those features.",
    completion: "Adding a feature requires no edit to a central handler.",
    families: ["history", "runtime", "decisions"],
    consequence: false,
    exposure: risk.exposure / history.eligibleCommits,
    persistence: risk.weightedPairs,
    severity: risk.branches + risk.fanIn + risk.fanOut,
  };
}

type Cluster = {
  directory: string;
  family: string;
  members: readonly string[];
  internalEdges: number;
  siblingEdges: number;
  externalConsumers: number;
  unresolvedEdges: number;
};

function capability(cluster: Cluster, history?: Cochange): Candidate {
  const members = new Set(cluster.members);
  const subject = cluster.directory + "/" + cluster.family;
  const related = history?.risks.filter((r) => members.has(r.path)) ?? [];
  const shared = related.flatMap((r) => r.coupling.filter((c) => members.has(c.path)));
  const support = Math.max(0, ...shared.map((c) => c.support));
  const signals = [
    metric("internal edges", cluster.internalEdges, cluster.siblingEdges),
    metric("external consumers", cluster.externalConsumers),
    metric("unresolved edges", cluster.unresolvedEdges),
  ];
  const families = ["naming", "runtime"];
  if (support >= 2) {
    families.push("history");
    signals.push(metric("weighted joint changes", support));
  }
  const counterevidence = ["Separate entry points may serve independent consumers."];
  if (cluster.unresolvedEdges)
    counterevidence.push("Unresolved imports limit the dependency evidence.");
  return {
    kind: "capability",
    owner: subject,
    subject,
    cause: "capability-boundary",
    locations: cluster.members.map(location),
    signals,
    counterevidence,
    invariant: "Keep the capability's public behavior stable.",
    recommendation:
      "Give related decisions one owner and route consumers through its public entry points.",
    completion: "An internal change leaves unrelated consumers untouched.",
    families,
    consequence: false,
    exposure: support / (history?.eligibleCommits || 1),
    persistence: support,
    severity: cluster.internalEdges / cluster.siblingEdges,
  };
}

export function campaigns(
  clusters: readonly Cluster[],
  history?: Cochange,
  additional: readonly Candidate[] = [],
) {
  const candidates = [...additional, ...clusters.map((c) => capability(c, history))];
  for (const risk of history?.risks ?? []) {
    if (!history || risk.weightedPairs < 1 || !risk.branches) continue;
    if (risk.fanIn + risk.fanOut < 2 || !risk.exports) continue;
    candidates.push(collision(risk, history));
  }
  return rankCampaigns(candidates);
}
