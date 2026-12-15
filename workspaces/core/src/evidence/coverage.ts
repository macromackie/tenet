import { Effect } from "effect";
import type { Inventory, Mode, Obligation } from "../contracts/index.ts";
import { invalid } from "./errors.ts";
import type { End } from "./manifest.ts";
import type { Coverage, Row } from "./report.ts";

export const reconcile = Effect.fnUntraced(function* <T extends { id: string }>(
  inv: Inventory,
  results: readonly T[],
  hasExcluded = false,
) {
  const known = new Set<string>(inv.items.map((item) => item.id));
  if (known.size !== inv.items.length) return yield* invalid("Duplicate inventory obligation");
  if (!hasExcluded && !known.size && !inv.emptyReason?.trim())
    return yield* invalid("Unexpected empty inventory");
  const byId = new Map<string, T>();
  for (const result of results) {
    if (byId.has(result.id)) return yield* invalid(`Duplicate assessment ${result.id}`);
    if (!known.has(result.id)) return yield* invalid(`Unknown obligation ${result.id}`);
    byId.set(result.id, result);
  }
  return byId;
});

export function coverage(rows: readonly Row[], excluded = 0): Coverage {
  const counts = {
    applicable: rows.length + excluded,
    requested: 0,
    holds: 0,
    violated: 0,
    unverified: 0,
    excluded,
    reused: 0,
  };
  for (const row of rows) {
    counts[row.outcome]++;
    if (row.outcome !== "excluded") counts.requested++;
    if (row.reused) counts.reused++;
  }
  return counts;
}

export function checkExclusion(mode: Mode, item: Obligation, outcome: Row["outcome"]) {
  if (outcome === "excluded" && (mode !== "mechanical" || item.binding.kind !== "semantic"))
    return Effect.fail(invalid("Invalid exclusion"));
  return Effect.void;
}

export function validComparison(inventory: Inventory, rows: readonly Row[]) {
  if (!inventory.comparison) return true;
  if (inventory.mode !== "mechanical" || inventory.scope !== "all") return false;
  const gaps = rows.filter((r) => r.scope === "comparison");
  return (
    gaps.length === 1 &&
    gaps[0]?.clause === "universal@1#policy-authority" &&
    gaps[0].outcome === "unverified"
  );
}

export function completion(end: End, rows: readonly Row[]) {
  const reason = incompleteReason(end, rows);
  return reason ? { complete: false, completeness_reason: reason } : { complete: true };
}

function incompleteReason(end: End, rows: readonly Row[]) {
  if (end === "cancelled") return "Verification cancelled";
  if (end === "failed") return "Verification failed";
  let comparison = false;
  for (const row of rows) {
    if (row.outcome === "excluded" || !row.reason) continue;
    if (row.side === "comparison" || row.side === "base") comparison = true;
    else if (row.outcome === "unverified") return "Unverified obligations";
    else return "Incomplete violation proofs";
  }
  return comparison ? "Incomplete comparison proofs" : undefined;
}

export function isComparison(item: Obligation) {
  return item.cell.endsWith("/base");
}

export function indexClaims(inv: Inventory) {
  const clauses = new Map<string, Map<string, Obligation[]>>();
  for (const item of inv.items) {
    const key = item.cell + "/" + item.clause;
    const subjects = clauses.getOrInsertComputed(key, () => new Map<string, Obligation[]>());
    subjects.getOrInsertComputed(item.subject, () => []).push(item);
  }
  return (cell: Obligation["cell"], clause: string) => clauses.get(cell + "/" + clause);
}
