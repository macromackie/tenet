import { reduce, type ChecklistDoc, type Claim, type ReviewJob } from "../../check/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import { claimById } from "./checklist-index.ts";
import type { Call } from "./protocol.ts";

type Identified = { id: Digest };
const positions = new WeakMap<readonly Identified[], Map<string, number>>();
function position(items: readonly Identified[], id: string) {
  const index = positions.getOrInsertComputed(
    items,
    () => new Map(items.map((item, i) => [item.id, i])),
  );
  return index.get(id) ?? -1;
}
export function handle(items: readonly Identified[], id: Digest, prefix = "C") {
  return prefix + (position(items, id) + 1);
}
export function resolve<T extends Identified>(items: readonly T[], ref: string) {
  if (ref.startsWith("b3:")) return items[position(items, ref)];
  return items[Number(ref.slice(1)) - 1];
}
type Plan = ReviewJob["plan"];
const plans = new WeakMap<Plan, ReturnType<typeof buildPlan>>();
function buildPlan(plan: Plan) {
  const paths = new Map(plan.paths.map((p) => [p.id, p.paths]));
  const sets = new Map(
    plan.sets.map((s) => [s.id, s.members.map(({ id, path }) => ({ id, path }))]),
  );
  return { paths, sets, rows: new Set(plan.claims.map((r) => r.row)) };
}
export function planIndex(plan: Plan) {
  return plans.getOrInsertComputed(plan, buildPlan);
}
type Menu = ReviewJob["probes"]["menu"];
const menus = new WeakMap<Menu, ReturnType<typeof buildMenu>>();
function buildMenu({ targets, consumers }: Menu) {
  const byClaim = Map.groupBy(consumers, (c) => c.claim);
  const byTarget = Map.groupBy(consumers, (c) => c.target);
  const links = new Map<Digest, { id: string; name: string }[]>();
  for (const [i, t] of targets.entries()) {
    const claims = new Set(byTarget.get(t.id)?.map((c) => c.claim));
    const ref = { id: "P" + (i + 1), name: t.tool };
    for (const claim of claims) links.getOrInsertComputed(claim, () => []).push(ref);
  }
  return { byClaim, byTarget, links };
}
export function menuIndex(job: ReviewJob) {
  return menus.getOrInsertComputed(job.probes.menu, buildMenu);
}
type Revision = ReviewJob["project"]["revision"];
const edits = new WeakMap<Revision, ReturnType<typeof indexChanges>>();
function indexChanges({ changes }: Revision) {
  const paths = new Map<string, number>();
  for (const [i, c] of changes.entries()) {
    if (c.before) paths.set(c.before.path, i);
    if (c.after) paths.set(c.after.path, i);
  }
  return paths;
}
export function changedPaths(job: Pick<ReviewJob, "project">) {
  return edits.getOrInsertComputed(job.project.revision, indexChanges);
}
export function claims(job: ReviewJob, doc: ChecklistDoc, state?: Claim["state"]) {
  const items = [];
  for (const [i, rule] of job.plan.claims.entries()) {
    const claim = claimById(doc, rule.id);
    if (!claim) continue;
    if (state ? claim.state !== state : claim.settled || rule.binding.kind !== "semantic") continue;
    items.push({ id: "C" + (i + 1), rule, claim });
  }
  const { paths } = planIndex(job.plan);
  const changed = changedPaths(job);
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
  const pending = new Set(reduce.pendingRequiredTargets(doc));
  return job.probes.menu.targets.flatMap((t, i) =>
    pending.has(t.id) ? [{ id: "P" + (i + 1), tool: t.tool }] : [],
  );
}
export function permittedProbes({ job, doc, batch }: Call) {
  const targets = new Set(batch ? [] : doc.activity.targets);
  const assigned = batch ? batch.parts.flatMap((p) => claimById(doc, p.claim) ?? []) : doc.claims;
  const { byClaim } = menuIndex(job);
  for (const claim of assigned) {
    if (claim.settled) continue;
    for (const { target } of byClaim.get(claim.id) ?? []) targets.add(target);
  }
  return targets;
}
export function undeliveredReceipts(c: Call) {
  const { job, doc, api } = c;
  const seen = new Set(
    doc.deliveries?.filter((d) => d.conversation === api.conversationId).flatMap((d) => d.refs),
  );
  const unread = new Set(doc.settledProbes.filter((p) => !seen.has(p.object)).map((p) => p.target));
  const allowed = permittedProbes(c);
  return job.probes.menu.targets.flatMap((t, i) =>
    unread.has(t.id) && allowed.has(t.id) ? ["P" + (i + 1)] : [],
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
  const { paths } = planIndex(job.plan);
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
  return planIndex(job.plan).sets.get(id) ?? [];
}
export function required(job: ReviewJob, claim: Claim) {
  return claim.required.map((id) => handle(job.probes.menu.targets, id, "P"));
}
export function probes(job: ReviewJob, id: Digest) {
  return menuIndex(job).links.get(id) ?? [];
}
