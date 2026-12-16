import type { ChecklistDoc, Claim, ReviewJob } from "../check/index.ts";
import type { Digest } from "../snapshot/index.ts";

type Identified = { id: Digest };
export function handle(items: readonly Identified[], id: Digest, prefix = "C") {
  return prefix + (items.findIndex((item) => item.id === id) + 1);
}
export function resolve<T extends Identified>(items: readonly T[], ref: string) {
  if (ref.startsWith("b3:")) return items.find((item) => item.id === ref);
  return items[Number(ref.slice(1)) - 1];
}
export function claims(job: ReviewJob, doc: ChecklistDoc, state?: Claim["state"]) {
  const current = new Map(doc.claims.map((c) => [c.id, c]));
  const items = [];
  for (const [i, rule] of job.plan.claims.entries()) {
    const claim = current.get(rule.id);
    if (!claim) continue;
    if (state ? claim.state !== state : claim.settled || rule.binding.kind !== "semantic") continue;
    items.push({ id: "C" + (i + 1), rule, claim });
  }
  const paths = new Map(job.plan.paths.map((p) => [p.id, p.paths]));
  const changed = new Set(
    job.project.revision.changes.flatMap((c) => [c.before?.path, c.after?.path]),
  );
  const groups = new Map<string, string[]>();
  const keyed = items.map((item) => {
    const { rule, id } = item;
    const impact = paths.get(rule.impact) ?? [];
    const governed = paths.get(rule.governed) ?? [];
    const edits = [
      ...new Set([...governed, ...impact, ...rule.policyPaths].filter((p) => changed.has(p))),
    ];
    const keys = [
      ...edits.map((p) => "edit " + p),
      ...impact.map((p) => "impact " + p),
      ...rule.policyPaths.map((p) => "policy " + p),
      ...probes(job, rule.id).map((p) => "probe " + p.id),
    ];
    for (const key of keys) groups.getOrInsertComputed(key, () => []).push(id);
    return { item, keys };
  });
  return keyed.map(({ item, keys }) => {
    for (const key of keys) {
      const group = groups.get(key);
      if (!group || group.length < 2) continue;
      const peer = group[0] === item.id ? group[1] : group[0];
      return { ...item, overlap: peer + " " + key.slice(0, 80) };
    }
    return { ...item, overlap: undefined };
  });
}
export function opening(job: ReviewJob, doc: ChecklistDoc) {
  return claims(job, doc).map(({ id, rule, overlap }) => {
    const { row, clause, cell } = rule;
    const name = clause === row || clause.startsWith(row + "#") ? clause : row + " " + clause;
    return (
      id + " " + name + (cell === "head/head" ? "" : " " + cell) + (overlap ? " ~ " + overlap : "")
    );
  });
}
export function subjects(job: ReviewJob, id: Digest) {
  const set = job.plan.sets.find((s) => s.id === id);
  return set?.members.map(({ id, path }) => ({ id, path })) ?? [];
}
export function required(job: ReviewJob, claim: Claim) {
  return claim.required.map((id) => handle(job.probes.menu.targets, id, "P"));
}
export function probes(job: ReviewJob, id: Digest) {
  const { targets, consumers } = job.probes.menu;
  const linked = new Set(consumers.filter((c) => c.claim === id).map((c) => c.target));
  return targets.flatMap((t, i) => (linked.has(t.id) ? [{ id: "P" + (i + 1), name: t.tool }] : []));
}
