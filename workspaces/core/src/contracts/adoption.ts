import { Effect, Schema } from "effect";
import { roleAssignment, readGeneratedPatterns, type FileRole } from "../graph/index.ts";
import { Digest, fingerprint } from "../kernel/index.ts";
import { GitOid, inventory } from "../snapshot/index.ts";
import { indexPolicy } from "./changes.ts";
import { explicitRoles } from "./config.ts";
import { CeilingRule } from "./decisions.ts";
import { contractsError, invalid } from "./errors.ts";
import type { MeasurementView, Obligation, Policy, Project, View } from "./index.ts";
import {
  calculateRatchet,
  history,
  sizeKey,
  sizeSubjects,
  type Sizes,
  type SizeSubject,
} from "./ratchet.ts";
import { reader } from "./source.ts";
import { source } from "./targets.ts";
import { ClauseId, Text } from "./validate.ts";

export const ceilingRule = Schema.is(CeilingRule);

const patterns = new WeakMap<MeasurementView, readonly string[]>();

const fileText = Effect.fnUntraced(function* (
  { snapshot, runtime }: MeasurementView,
  path: string,
) {
  const { value } = yield* runtime.run(snapshot.file, path);
  if (!value || value.mode === "symlink") return null;
  return { entry: value, text: new TextDecoder().decode(yield* snapshot.bytes(value.hash)) };
});

const productionSource = Effect.fnUntraced(function* (
  view: MeasurementView,
  path: string,
  override: FileRole | undefined,
  generated: readonly string[],
) {
  if (roleAssignment(path, "", generated, override).role !== "production") return;
  const file = yield* fileText(view, path);
  if (!file) return;
  const assignment = roleAssignment(path, file.text, generated, override);
  if (assignment.role !== "production") return;
  if (!override && path.endsWith(".rs")) {
    const {
      value: { value },
    } = yield* view.runtime.run(view.graph.role, path);
    if (value.source === "attribute" && value.role === "test") return;
  }
  return { ...file, reason: assignment.reason };
});

export const production = Effect.fnUntraced(function* (
  view: MeasurementView,
  policy: Policy,
  paths: readonly string[],
  overrides = policy.config?.roles,
) {
  const { snapshot, runtime } = view;
  const roles = explicitRoles(overrides);
  const hazards = new Set(policy.config?.hazard.map((h) => h.path));
  const generated = patterns.get(view) ?? [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(snapshot, reader(runtime))),
  ];
  patterns.set(view, generated);
  const files = new Map<string, NonNullable<Effect.Success<ReturnType<typeof productionSource>>>>();
  for (const path of paths) {
    if (!source.test(path) || hazards.has(path)) continue;
    const [override] = roles(path);
    const input = yield* productionSource(view, path, override, generated);
    if (input) files.set(path, input);
  }
  return files;
});

const perFile = new WeakMap<Policy, Map<string, SizeSubject[]>>();
const measured = new WeakMap<MeasurementView, Map<string, Sizes>>();

function measurementKey(policy: Policy, root: string) {
  return fingerprint({
    root,
    roles: policy.config?.roles ?? {},
    hazards: policy.config?.hazard.map((h) => h.path) ?? [],
  });
}

const measure = Effect.fn("tenet.contracts.measure")(function* (
  view: MeasurementView,
  policy: Policy,
  root = "",
) {
  const cache = measured.getOrInsertComputed(view, () => new Map<string, Sizes>());
  const key = measurementKey(policy, root);
  const existing = cache.get(key);
  if (existing) return existing;
  const paths = (yield* view.runtime.run(view.snapshot.glob, "**/*")).value;
  const scoped = root ? paths.filter((path) => path.startsWith(root + "/")) : paths;
  const result: Sizes = { files: new Map(), gaps: new Set() };
  const rows = perFile.getOrInsertComputed(policy, () => new Map<string, SizeSubject[]>());
  for (const [path, { entry, text, reason }] of yield* production(view, policy, scoped)) {
    const role = path.endsWith(".rs")
      ? (yield* view.runtime.run(view.graph.role, path)).value.value
      : null;
    const identity = sizeKey(root, path, entry, reason, role);
    const prior = rows.get(identity);
    if (prior) {
      result.files.set(path, prior);
      continue;
    }
    const { value: facts } = yield* view.runtime.run(view.graph.facts, path);
    if (!facts.value || facts.issues?.some((issue) => issue.kind === "parse")) {
      result.gaps.add(path);
      continue;
    }
    const sizes = sizeSubjects(path, text, facts.value, reason);
    rows.set(identity, sizes);
    result.files.set(path, sizes);
  }
  cache.set(key, result);
  return result;
});

const contexts = Effect.fnUntraced(function* (project: Project, policy: Policy, root: string) {
  const base = project.baseSha ? yield* measure(project.base, policy, root) : null;
  const seed = project.seed ? yield* measure(project.seed, policy, root) : null;
  const head = yield* measure(project.head, policy, root);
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

function authorityRoot(policy: Policy, authority: string) {
  return policy.contracts.find((c) => c.clauses.some((clause) => clause.id === authority))?.root;
}

function applies(item: Obligation, side: string, root: string) {
  return (
    item.cell.startsWith(side + "/") &&
    item.scope !== "discovery" &&
    (!root || item.target.startsWith(root + "/"))
  );
}

export const bindRatchet = Effect.fn("tenet.contracts.bindRatchet")(function* (
  project: Project,
  items: Obligation[],
) {
  for (const side of ["base", "head"] as const) {
    const policy = project[side].policy;
    const record = policy.ceiling_ratchet;
    if (!record) continue;
    const root = authorityRoot(policy, record.authority);
    if (root === undefined) return yield* invalid("Missing ceiling authority " + record.authority);
    let context: Effect.Success<ReturnType<typeof contexts>> | undefined;
    for (const [index, item] of items.entries()) {
      if (!applies(item, side, root)) continue;
      if (!record.rules.some((rule) => rule === item.clause)) continue;
      context ??= yield* contexts(project, policy, root);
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
const Candidate = Schema.Struct({ authority: ClauseId, owner: Text, root: Text, from: Digest });
export const AdoptionPreview = Schema.Struct({
  authority: Schema.NullOr(ClauseId),
  from: Schema.NullOr(Digest),
  candidates: Schema.Array(Candidate),
  root: Schema.NullOr(Text),
  rules: Schema.Array(CeilingRule),
  active: Schema.Boolean,
  seed: Schema.NullOr(GitOid),
  covered: Schema.Natural,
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

const candidatesFor = Effect.fnUntraced(function* (
  policy: Policy,
  subjects: ReturnType<typeof debt>[],
) {
  const active = policy.ceiling_ratchet;
  if (!active && !subjects.length) return [];
  const { entries } = yield* indexPolicy(policy);
  const candidates: (typeof Candidate.Type)[] = [];
  const eligible = new Map<string, boolean>();
  for (const [authority, { contract, effective: from }] of entries) {
    const { root, owner } = contract;
    if (active && active.authority !== authority) continue;
    if (
      !active &&
      root &&
      !eligible.getOrInsertComputed(root, () => subjects.some((s) => s.path.startsWith(root + "/")))
    )
      continue;
    candidates.push({ authority, owner, root: root || ".", from });
  }
  return candidates;
});

function previewAuthority(
  policy: Policy,
  candidates: (typeof Candidate.Type)[],
  subjects: ReturnType<typeof debt>[],
) {
  const owners = new Set(candidates.map((c) => c.owner));
  const owner = owners.size === 1 ? (candidates[0]?.owner ?? null) : null;
  const fallback = { root: null, owner, authority: null, from: null };
  const candidate = candidates.length === 1 ? (candidates[0] ?? fallback) : fallback;
  const record = policy.ceiling_ratchet;
  const rules = record?.rules ?? CeilingRule.literals;
  const { root } = candidate;
  const covered = subjects.filter((s) => {
    const clause = s.nominal === 300 ? CeilingRule.literals[0] : CeilingRule.literals[1];
    return record && rules.includes(clause) && (root === "." || s.path.startsWith(root + "/"));
  });
  return {
    active: !!record,
    candidates: candidates.length === 1 ? [] : candidates,
    ...candidate,
    rules,
    covered: covered.length,
  };
}

export const adoptionPreview = Effect.fn("tenet.contracts.adoptionPreview")(function* (
  view: View,
  details = true,
) {
  const { files, gaps } = yield* measure(view, view.policy);
  const subjects = [...files.values()]
    .flat()
    .filter((s) => s.lines > s.nominal)
    .map(debt);
  const candidates = yield* candidatesFor(view.policy, subjects);
  const record = view.policy.ceiling_ratchet;
  const proposed_seed = !record && view.root ? (yield* inventory(view.root)).head : null;
  return {
    ...previewAuthority(view.policy, candidates, subjects),
    seed: record?.seed ?? null,
    subjects: details ? subjects : [],
    count: subjects.length,
    excess_lines: subjects.reduce((sum, s) => sum + s.excess, 0),
    proposed_seed,
    gaps: [...gaps],
  } satisfies AdoptionPreview;
}, Effect.mapError(contractsError));
