import { Effect, Schema } from "effect";
import { roleAssignment, readGeneratedPatterns, type FileRole } from "../graph/index.ts";
import { fingerprint } from "../kernel/index.ts";
import { inventory } from "../snapshot/index.ts";
import { explicitRoles } from "./config.ts";
import { CeilingRule } from "./decisions.ts";
import { contractsError } from "./errors.ts";
import type { PolicyChange, MeasurementView, Obligation, Policy, Project, View } from "./index.ts";
import {
  calculateRatchet,
  history,
  sizeSubjects,
  type Sizes,
  type SizeSubject,
} from "./ratchet.ts";
import { reader } from "./source.ts";
import { source } from "./targets.ts";
import { Text } from "./validate.ts";

export const ceilingRule = Schema.is(CeilingRule);

const patterns = new WeakMap<MeasurementView, readonly string[]>();

const fileText = Effect.fnUntraced(function* (
  { snapshot, runtime }: MeasurementView,
  path: string,
) {
  const { value } = yield* runtime.run(snapshot.file, path);
  if (!value || value.mode === "symlink") return null;
  return new TextDecoder().decode(yield* snapshot.bytes(value.hash));
});

const productionSource = Effect.fnUntraced(function* (
  view: MeasurementView,
  path: string,
  override: FileRole | undefined,
  generated: readonly string[],
) {
  if (roleAssignment(path, "", generated, override).role !== "production") return;
  const text = yield* fileText(view, path);
  if (text === null) return;
  const assignment = roleAssignment(path, text, generated, override);
  if (assignment.role !== "production") return;
  if (!override && path.endsWith(".rs")) {
    const {
      value: { value },
    } = yield* view.runtime.run(view.graph.role, path);
    if (value.source === "attribute" && value.role === "test") return;
  }
  return { text, reason: assignment.reason };
});

export const production = Effect.fnUntraced(function* (
  view: MeasurementView,
  policy: Policy,
  paths: readonly string[],
) {
  const { snapshot, runtime } = view;
  const roles = explicitRoles(policy.config?.roles);
  const hazards = new Set(policy.config?.hazard.map((h) => h.path));
  const generated = patterns.get(view) ?? [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(snapshot, reader(runtime))),
  ];
  patterns.set(view, generated);
  const files = new Map<string, { text: string; reason: string }>();
  for (const path of paths) {
    if (!source.test(path) || hazards.has(path)) continue;
    const [override] = roles(path);
    const input = yield* productionSource(view, path, override, generated);
    if (input) files.set(path, input);
  }
  return files;
});

const measured = new WeakMap<MeasurementView, Map<string, Sizes>>();

const measure = Effect.fn("tenet.contracts.measure")(function* (
  view: MeasurementView,
  policy: Policy,
) {
  const cache = measured.getOrInsertComputed(view, () => new Map<string, Sizes>());
  const key = fingerprint({
    roles: policy.config?.roles ?? {},
    hazards: policy.config?.hazard.map((h) => h.path) ?? [],
  });
  const existing = cache.get(key);
  if (existing) return existing;
  const paths = (yield* view.runtime.run(view.snapshot.glob, "**/*")).value;
  const result: Sizes = { files: new Map(), gaps: new Set() };
  for (const [path, { text, reason }] of yield* production(view, policy, paths)) {
    const { value: facts } = yield* view.runtime.run(view.graph.facts, path);
    if (!facts.value || facts.issues?.some((issue) => issue.kind === "parse")) {
      result.gaps.add(path);
      continue;
    }
    result.files.set(path, sizeSubjects(path, text, facts.value, reason));
  }
  cache.set(key, result);
  return result;
});

const contexts = Effect.fnUntraced(function* (project: Project, policy: Policy) {
  const base = project.baseSha ? yield* measure(project.base, policy) : null;
  const seed = project.seed ? yield* measure(project.seed, policy) : null;
  const head = yield* measure(project.head, policy);
  return (item: Obligation, authority: string) => {
    const sizes = item.cell.endsWith("/base") ? base : head;
    const row = sizes?.files.get(item.target)?.find((s) => s.subject === item.subject);
    if (!row || !sizes) return;
    return calculateRatchet({
      nominal: row.nominal,
      actual: row.lines,
      role: "production",
      role_reason: row.reason,
      authority,
      headOnly: project.comparison === "head-only",
      ...history(row, seed, base, sizes),
    });
  };
});

export const bindRatchet = Effect.fn("tenet.contracts.bindRatchet")(function* (
  project: Project,
  items: Obligation[],
) {
  for (const side of ["base", "head"] as const) {
    const policy = project[side].policy;
    const record = policy.ceiling_ratchet;
    if (!record) continue;
    let context: Effect.Success<ReturnType<typeof contexts>> | undefined;
    for (const [index, item] of items.entries()) {
      if (!item.cell.startsWith(side + "/") || item.scope === "discovery") continue;
      if (!record.rules.some((rule) => rule === item.clause)) continue;
      context ??= yield* contexts(project, policy);
      const ratchet = context(item, record.authority);
      const requirement = fingerprint({
        rule: item.requirement,
        seed: record.seed,
        base: project.baseSha ?? null,
      });
      if (ratchet) items[index] = { ...item, requirement, ratchet };
      else
        items[index] = {
          ...item,
          requirement,
          measurementGap: "Missing ceiling measurement for " + item.subject,
        };
    }
  }
});

const Debt = Schema.Struct({
  subject: Text,
  path: Text,
  nominal: Schema.Literals([50, 300]),
  actual: Schema.Natural,
  excess: Schema.Natural,
});
export const AdoptionPreview = Schema.Struct({
  subjects: Schema.Array(Debt),
  count: Schema.Natural,
  excess_lines: Schema.Natural,
  owner: Schema.NullOr(Text),
  proposed_seed: Schema.NullOr(Text),
  gaps: Schema.Array(Text),
});
export type AdoptionPreview = typeof AdoptionPreview.Type;

function debt({ subject, path, nominal, lines }: SizeSubject) {
  return { subject, path, nominal, actual: lines, excess: lines - nominal };
}

export const adoptionPreview = Effect.fn("tenet.contracts.adoptionPreview")(function* (view: View) {
  const { files, gaps } = yield* measure(view, view.policy);
  const subjects = [...files.values()]
    .flat()
    .filter((s) => s.lines > s.nominal)
    .map(debt);
  const owners = new Set(view.policy.contracts.filter((c) => !c.root).map((c) => c.owner));
  const record = view.policy.ceiling_ratchet;
  const owner = record?.owner ?? (owners.size === 1 ? ([...owners][0] ?? null) : null);
  const proposed_seed = record?.seed ?? (view.root ? (yield* inventory(view.root)).head : null);
  return {
    subjects,
    count: subjects.length,
    excess_lines: subjects.reduce((sum, s) => sum + s.excess, 0),
    owner,
    proposed_seed,
    gaps: [...gaps],
  } satisfies AdoptionPreview;
}, Effect.mapError(contractsError));

// Keep strict proofs for the newly authorized debt in the comparison partition.
export function adoptionChanges(project: Project, items: readonly Obligation[]) {
  const record = project.head.policy.ceiling_ratchet;
  const changes: PolicyChange[] = [];
  if (!record || project.base.policy.ceiling_ratchet) return changes;
  for (const clause of record.rules) {
    const prior = items.filter((item) => item.cell === "base/head" && item.clause === clause);
    const from = prior[0]?.requirement;
    if (!from) continue;
    const subjects = new Set(prior.map((item) => item.subject));
    const covered = items.filter(
      (item) =>
        item.cell === "head/head" &&
        item.clause === clause &&
        subjects.has(item.subject) &&
        item.ratchet?.outcome === "debt",
    );
    const next = covered[0]?.requirement;
    if (!next) continue;
    const { id, owner, reason } = record;
    changes.push({
      clause,
      kind: "modified",
      baseOwner: owner,
      affectedOwners: [owner],
      successors: [clause],
      missingProjections: [],
      obsoleteChecks: [],
      lostSubjects: covered.map((item) => item.subject),
      baseRequirement: from,
      headRequirement: next,
      decision: { id, owner, reason, from, replaces: [clause], successor: [clause] },
    });
  }
  return changes;
}
