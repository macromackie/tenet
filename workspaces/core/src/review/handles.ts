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
    if (rule.scope === "equivalence") keys.splice(0, keys.length, "equivalence " + rule.row);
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
export function pendingProbes(job: ReviewJob, doc: ChecklistDoc) {
  const settled = new Set(doc.settledProbes.map((p) => p.target));
  const required = new Set(doc.activity.targets);
  const open = new Set(doc.claims.filter((c) => !c.settled).map((c) => c.id));
  const active = new Set(
    job.probes.menu.consumers.filter((x) => open.has(x.claim)).map((x) => x.target),
  );
  return job.probes.menu.targets.flatMap((t, i) =>
    !settled.has(t.id) && (required.has(t.id) || active.has(t.id))
      ? [{ id: "P" + (i + 1), tool: t.tool }]
      : [],
  );
}
export function preview(paths: readonly string[], n = 5) {
  const shown = paths.slice(0, n);
  if (paths.length > n) shown.push("+" + (paths.length - n));
  return shown;
}
export function policyInfo(rule: ReviewJob["plan"]["claims"][number]) {
  const binding = rule.binding;
  if (binding.kind !== "semantic" || !binding.equivalence) return;
  const { authority, policies, successors } = binding.equivalence;
  return { authority, successors, policies: policies.map(({ side, path }) => ({ side, path })) };
}
export function defaultSide(claim: Pick<Claim, "cell">, kind: string) {
  const base = kind === "policy" ? claim.cell.startsWith("base/") : claim.cell.endsWith("/base");
  return base ? ("base" as const) : ("head" as const);
}
export function sides(rule: ReviewJob["plan"]["claims"][number]) {
  if (rule.scope === "equivalence") return { policySide: "both", codeSide: null };
  return {
    policySide: defaultSide(rule, "policy"),
    codeSide: defaultSide(rule, "file"),
  };
}
export function opening(job: ReviewJob, doc: ChecklistDoc) {
  const paths = new Map(job.plan.paths.map((p) => [p.id, p.paths]));
  const open = claims(job, doc).map(({ id, rule, overlap }) => {
    const { row, clause, scope } = rule;
    return {
      id,
      row,
      clause,
      scope,
      ...sides(rule),
      policy: policyInfo(rule) ?? preview(rule.policyPaths, 3),
      governed: preview(paths.get(rule.governed) ?? [], 3),
      overlap,
    };
  });
  const probes = pendingProbes(job, doc).map(({ id, tool }) => id + " " + tool);
  return { open, probes };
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
