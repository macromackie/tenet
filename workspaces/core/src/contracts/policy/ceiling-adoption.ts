import { Effect, Schema } from "effect";
import { roleAssignment, readGeneratedPatterns, type FileRole } from "../../graph/index.ts";
import { Digest, fingerprint, GitOid } from "../../snapshot/index.ts";
import { indexPolicy } from "./requirements.ts";
import { explicitRoles } from "./tenet-config.ts";
import { CeilingRule } from "./decisions.ts";
import { contractsError } from "./errors.ts";
import type { MeasurementView, View } from "./project-view.ts";
import type { Policy } from "./policy-schema.ts";
import { sizeKey, sizeSubjects, type Sizes, type SizeSubject } from "./ratchet.ts";

import { source } from "./source-kinds.ts";
import { ClauseId, Text } from "./policy-values.ts";

export const ceilingRule = Schema.is(CeilingRule);

const patterns = new WeakMap<MeasurementView, readonly string[]>();

const fileText = Effect.fnUntraced(function* ({ snapshot }: MeasurementView, path: string) {
  const value = snapshot.file(path);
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
    const { value } = yield* view.graph.role(path);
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
  const { snapshot } = view;
  const roles = explicitRoles(overrides);
  const hazards = new Set(policy.config?.hazard.map((h) => h.path));
  const generated = patterns.get(view) ?? [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(snapshot)),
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

export const measure = Effect.fn("tenet.contracts.measure")(function* (
  view: MeasurementView,
  policy: Policy,
  selection: string | ReadonlySet<string> = "",
) {
  const cache = measured.getOrInsertComputed(view, () => new Map<string, Sizes>());
  const key = fingerprint({
    selection: typeof selection === "string" ? selection : [...selection].sort(),
    roles: policy.config?.roles ?? {},
    hazards: policy.config?.hazard.map((h) => h.path) ?? [],
  });
  const existing = cache.get(key);
  if (existing) return existing;
  const all = view.snapshot.glob("**/*");
  const root = typeof selection === "string" ? selection : "";
  const paths = all.filter((path) =>
    typeof selection === "string" ? !root || path.startsWith(root + "/") : selection.has(path),
  );
  const result = yield* measureFiles(view, policy, root, paths);
  cache.set(key, result);
  return result;
});

const measureFiles = Effect.fnUntraced(function* (
  view: MeasurementView,
  policy: Policy,
  root: string,
  paths: readonly string[],
) {
  const result: Sizes = { files: new Map(), gaps: new Set() };
  const rows = perFile.getOrInsertComputed(policy, () => new Map<string, SizeSubject[]>());
  for (const [path, { entry, text, reason }] of yield* production(view, policy, paths)) {
    const role = path.endsWith(".rs") ? (yield* view.graph.role(path)).value : null;
    const identity = sizeKey(root, path, entry, reason, role);
    const prior = rows.get(identity);
    if (prior) {
      result.files.set(path, prior);
      continue;
    }
    const facts = yield* view.graph.metrics(path);
    if (!facts.value || facts.issues?.some((issue) => issue.kind === "parse")) {
      result.gaps.add(path);
      continue;
    }
    const sizes = sizeSubjects(path, text, facts.value, reason);
    rows.set(identity, sizes);
    result.files.set(path, sizes);
  }
  return result;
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

export const previewSeeds = new WeakMap<View, string | null>();
export const adoptionPreview = Effect.fn("tenet.contracts.adoptionPreview")(function* (
  view: View,
  details = true,
) {
  const { files, gaps: measurementGaps } = yield* measure(view, view.policy);
  const gaps = new Set(measurementGaps);
  const subjects = [...files.values()]
    .flat()
    .filter((s) => s.lines > s.nominal)
    .map(debt);
  const candidates = yield* candidatesFor(view.policy, subjects);
  const record = view.policy.ceiling_ratchet;
  const preview = previewAuthority(view.policy, candidates, subjects);
  reviewBinding(preview, record, gaps);
  const proposed_seed = !record ? (previewSeeds.get(view) ?? null) : null;
  return {
    ...preview,
    seed: record?.seed ?? null,
    subjects: details ? subjects : [],
    count: subjects.length,
    excess_lines: subjects.reduce((sum, s) => sum + s.excess, 0),
    proposed_seed,
    gaps: [...gaps],
  } satisfies AdoptionPreview;
}, Effect.mapError(contractsError));

function reviewBinding(
  preview: ReturnType<typeof previewAuthority>,
  record: Policy["ceiling_ratchet"],
  gaps: Set<string>,
) {
  if (record && (!preview.from || preview.from !== record.from || preview.owner !== record.owner)) {
    gaps.add(
      "Explicit owner rebind required for " +
        record.authority +
        ". Stored " +
        record.from +
        ", computed " +
        (preview.from ?? "missing"),
    );
    preview.covered = 0;
    preview.active = false;
  }
}
