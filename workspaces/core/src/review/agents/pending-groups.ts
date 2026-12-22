import {
  availableReport,
  type ChecklistDoc,
  type ReviewJob,
  type Claim,
} from "../../check/index.ts";
import { planIndex, changedPaths } from "../journal/handles.ts";
import { liveBatch, type Call, type Failures } from "../journal/protocol.ts";

export function pendingClaims(doc: ChecklistDoc) {
  const busy = new Set(doc.batches.filter(liveBatch).flatMap((b) => b.parts.map((p) => p.claim)));
  for (const p of doc.proposals) if (p.status === "open") busy.add(p.claim);
  const current = new Map(doc.claims.map((c) => [c.id, c]));
  for (const d of doc.decisions) {
    const c = current.get(d.part.claim);
    if (c && availableReport(doc, c, d)) busy.add(c.id);
  }
  return new Set(doc.claims.filter((c) => !c.settled && !busy.has(c.id)).map((c) => c.id));
}
export function unreported(doc: ChecklistDoc, batch: ChecklistDoc["batches"][number]) {
  const reports = doc.decisions.filter((d) => batch.reports.includes(d.id));
  return batch.parts
    .filter((p) => !reports.some((d) => p.claim === d.part.claim && p.subjects === d.part.subjects))
    .map((p) => p.claim);
}

export function failedClaims(doc: ChecklistDoc, failures: Failures = {}) {
  const attempts = new Map<Claim["id"], { attempts: number; reason: string }>();
  const record = (claims: readonly Claim["id"][], reason: string) => {
    for (const id of new Set(claims)) {
      const count = attempts.get(id)?.attempts ?? 0;
      attempts.set(id, { attempts: count + 1, reason });
    }
  };
  for (const batch of doc.batches) {
    if (batch.status === "expired" && !batch.proposal && !failures[String(batch.task)])
      record(unreported(doc, batch), "Assignment expired");
  }
  for (const failure of Object.values(failures)) {
    if (!failure.proposal) record(failure.claims, failure.reason);
  }
  return attempts;
}

export function automatic(doc: ChecklistDoc, failures?: Failures) {
  const pending = pendingClaims(doc);
  for (const [id, failure] of failedClaims(doc, failures))
    if (failure.attempts >= 2) pending.delete(id);
  return pending;
}

type Candidate = {
  id: string;
  weight: number;
  paths: readonly string[];
  probes: readonly string[];
};
function related(group: Candidate[], remaining: Set<Candidate>) {
  const paths = new Set(group.flatMap((c) => c.paths));
  const probes = new Set(group.flatMap((c) => c.probes));
  let best: Candidate | undefined;
  let score = 0;
  for (const item of remaining) {
    let shared = 0;
    for (const path of item.paths) if (paths.has(path)) shared++;
    const weight = shared + (item.probes.some((p) => probes.has(p)) ? 0.5 : 0);
    if (weight > score) {
      best = item;
      score = weight;
    }
    if (score === paths.size + (probes.size ? 0.5 : 0)) break;
  }
  return best;
}

function cluster(items: Candidate[]) {
  const remaining = new Set(items);
  const groups = [];
  for (const first of remaining) {
    const group = [first];
    remaining.delete(first);
    while (group.length < 4 && remaining.size) {
      const next = related(group, remaining);
      if (!next) break;
      remaining.delete(next);
      group.push(next);
    }
    groups.push({
      ids: group.map((item) => item.id),
      weight: group.reduce((sum, c) => sum + c.weight, 0),
    });
  }
  return groups;
}

type Planning = Pick<ReviewJob, "plan"> & Partial<Pick<ReviewJob, "project">>;
function candidates({ plan, project }: Planning, doc: ChecklistDoc) {
  const { paths, sets } = planIndex(plan);
  const changed = project && changedPaths({ project });
  const probes = new Map(doc.claims.map((c) => [c.id, c.required]));
  function footprint(rule: ReviewJob["plan"]["claims"][number]) {
    const result = new Set(rule.policyPaths);
    for (const id of [rule.governed, rule.impact])
      for (const path of paths.get(id) ?? []) if (changed?.has(path)) result.add(path);
    return result.size;
  }
  return (rule: ReviewJob["plan"]["claims"][number], index: number): Candidate => {
    const impact = paths.get(rule.impact);
    const evidence = impact?.length ? impact : paths.get(rule.governed);
    return {
      weight: 1 + (sets.get(rule.subjects)?.length ?? 0) + footprint(rule),
      id: "C" + (index + 1),
      paths: evidence?.length ? evidence : rule.policyPaths,
      probes: probes.get(rule.id) ?? [],
    };
  };
}

export function pendingGroups({
  job,
  doc,
  failures,
  rows,
  claims,
  partition,
}: Pick<Call, "doc" | "failures"> & {
  job: Planning;
  rows?: readonly string[] | undefined;
  claims?: ReadonlySet<string> | undefined;
  partition?: "auto" | "claim" | undefined;
}) {
  const selected = new Set(rows);
  const pending = claims ?? automatic(doc, failures);
  const candidate = candidates(job, doc);
  const groups = new Map<string, Candidate[]>();
  for (const [i, rule] of job.plan.claims.entries()) {
    if (!pending.has(rule.id) || rule.binding.kind !== "semantic") continue;
    if (selected.size && !selected.has(rule.row)) continue;
    const key = partition === "auto" ? rule.row : rule.id;
    groups.getOrInsertComputed(key, () => []).push(candidate(rule, i));
  }
  // Stable sorting preserves plan order for ties and keeps memoized child keys reproducible.
  return [...groups.values()]
    .flatMap(cluster)
    .sort((a, b) => b.weight - a.weight)
    .map((group) => group.ids);
}
