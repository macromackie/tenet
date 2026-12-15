import { Effect, Schema } from "effect";
import { Cell, comparisonSide, type Inventory, type Obligation } from "../contracts/index.ts";
import { Digest, fingerprint } from "../kernel/index.ts";
import { Text } from "./decode.ts";
import { invalid } from "./errors.ts";
import { rowOrder } from "./findings.ts";
import type { Row } from "./report.ts";
import type { Sealed } from "./seal.ts";

export const reason = "Semantic obligation excluded in mechanical mode";
export const ExclusionGroup = Schema.Struct({
  cell: Cell,
  clause: Text,
  scope: Text,
  requirement: Digest,
  reason: Text,
  subjects: Schema.NonEmptyArray(Schema.Natural),
});
export type ExclusionGroup = typeof ExclusionGroup.Type;

const Dictionary = Schema.Struct({
  subjects: Schema.Array(Text),
  groups: Schema.Array(ExclusionGroup),
});
type Dictionary = typeof Dictionary.Type;

function groupKey({ cell, clause, scope }: Pick<Obligation, "cell" | "clause" | "scope">) {
  return JSON.stringify([cell, clause, scope]);
}

function valid({ subjects, groups }: Dictionary) {
  if (!subjects.every((s, i) => !i || s > (subjects[i - 1] ?? ""))) return false;
  const seen = new Set<string>();
  const used = new Set<number>();
  for (const group of groups) {
    const key = groupKey(group);
    if (seen.has(key) || group.reason !== reason) return false;
    seen.add(key);
    let previous = -1;
    for (const index of group.subjects) {
      if (index <= previous || index >= subjects.length) return false;
      used.add(index);
      previous = index;
    }
  }
  return used.size === subjects.length;
}

export const Exclusions = Dictionary.check(Schema.makeFilter(valid));
export type Exclusions = typeof Exclusions.Type;

export function disjoint(inv: Inventory, exclusions: Exclusions) {
  if (inv.mode !== "mechanical" && exclusions.groups.length) return false;
  const indices = new Map(exclusions.subjects.map((s, i) => [s, i]));
  const groups = new Map(exclusions.groups.map((g) => [groupKey(g), g.subjects]));
  return (
    inv.items.every((item) => item.binding.kind !== "semantic" || inv.mode !== "mechanical") &&
    inv.items.every(
      (item) => !groups.get(groupKey(item))?.includes(indices.get(item.subject) ?? -1),
    )
  );
}

type Group = Omit<ExclusionGroup, "subjects"> & { subjects: [number, ...number[]] };

const groupsFor = Effect.fnUntraced(function* (inventory: Inventory, indices: Map<string, number>) {
  const grouped = new Map<string, Group>();
  function* batches() {
    yield* inventory.omitted ?? [];
    for (const item of inventory.items) {
      if (item.binding.kind !== "semantic") continue;
      const { cell, clause, scope, subject, requirement } = item;
      if (fingerprint({ cell, clause, scope, subject }) !== item.id) yield null;
      yield { cell, clause, scope, requirement, subjects: [subject] };
    }
  }
  for (const batch of batches()) {
    if (!batch) return yield* invalid("Invalid exclusion identity");
    const { cell, clause, scope, requirement } = batch;
    const key = groupKey(batch);
    let group = grouped.get(key);
    if (group && group.requirement !== requirement)
      return yield* invalid("Conflicting requirement");
    for (const name of batch.subjects) {
      const index = indices.get(name);
      if (index === undefined) return yield* invalid("Missing excluded subject");
      if (group) group.subjects.push(index);
      else {
        group = { cell, clause, scope, requirement, reason, subjects: [index] };
        grouped.set(key, group);
      }
    }
  }
  const groups = [...grouped.values()];
  for (const group of groups) group.subjects.sort((a, b) => a - b);
  return groups;
});

export const partition = Effect.fn("tenet.evidence.partition")(function* (inventory: Inventory) {
  const items: Obligation[] = [];
  const names = new Set<string>();
  for (const item of inventory.items) {
    if (inventory.mode === "mechanical" && item.binding.kind === "semantic")
      names.add(item.subject);
    else items.push(item);
  }
  const { omitted, ...rest } = inventory;
  for (const group of omitted ?? []) for (const name of group.subjects) names.add(name);
  const subjects = [...names].sort();
  const indices = new Map(subjects.map((s, i) => [s, i]));
  const groups = names.size ? yield* groupsFor(inventory, indices) : [];
  const exclusions = { subjects, groups };
  const requested = { ...rest, items };
  if (!valid(exclusions) || !disjoint(requested, exclusions))
    return yield* invalid("Duplicate exclusion");
  return { inventory: requested, exclusions };
});

export function summaries({ groups }: Exclusions) {
  const results = new Map<
    string,
    { clause: string; scope: string; reason: string; count: number }
  >();
  for (const { cell, clause, scope, reason, subjects } of groups) {
    if (cell.endsWith("/base")) continue;
    const key = JSON.stringify([clause, scope, reason]);
    results.getOrInsertComputed(key, () => ({ clause, scope, reason, count: 0 })).count +=
      subjects.length;
  }
  return [...results.values()];
}

function* members(data: Exclusions, prior: boolean) {
  for (const { cell, clause, scope, requirement, subjects } of data.groups) {
    if (prior ? cell !== "base/head" : cell.endsWith("/base")) continue;
    for (const index of subjects) {
      const subject = data.subjects[index];
      if (subject === undefined) continue;
      const identity = { cell, clause, subject, scope };
      yield { ...identity, id: fingerprint(identity), requirement };
    }
  }
}

// Only base-policy claims on proposed code participate in authority reconciliation.
export function withPrior(inventory: Inventory, data?: Exclusions): Inventory {
  if (!inventory.policyChanges?.length || !data) return inventory;
  const items = [...inventory.items];
  for (const item of members(data, true))
    items.push({ ...item, target: item.subject, binding: { kind: "semantic" } });
  return { ...inventory, items };
}

export function expandedRows(data: Exclusions): Row[] {
  const rows: Row[] = [];
  for (const { id, cell, clause, subject, scope } of members(data, false))
    rows.push({
      id,
      clause,
      subject,
      scope,
      side: comparisonSide({ cell, scope }),
      reason,
      outcome: "excluded",
      reused: false,
      evidence: [],
    });
  return rows;
}

export function expand(sealed: Sealed) {
  const { report, manifest } = sealed;
  if (!manifest.exclusions?.groups.length) return report;
  const obligations = [...report.obligations, ...expandedRows(manifest.exclusions)].sort(rowOrder);
  return { ...report, obligations };
}
