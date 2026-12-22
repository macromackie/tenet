import type { ChecklistPlan, Subject } from "../contracts/index.ts";
import type { Digest } from "../snapshot/index.ts";
import type { Consumer } from "./types.ts";
import type { Use } from "./requirements.ts";
type Group = { uses: Use[] };
export function reviewIndex(plan: ChecklistPlan) {
  const sets = new Map(plan.paths.map((s) => [s.id, new Set(s.paths)]));
  const reviews = new Map<string, Map<Digest, Digest[]>>();
  for (const claim of plan.claims) {
    if (claim.binding.kind !== "semantic" || claim.disposition !== "review") continue;
    const byScope = reviews.getOrInsertComputed(claim.cell, () => new Map());
    byScope.getOrInsertComputed(claim.governed, () => []).push(claim.id);
  }
  return ({ cell, sources }: { cell: string; sources: readonly string[] }) => {
    const result: Digest[] = [];
    for (const [scope, claims] of reviews.get(cell) ?? []) {
      const paths = sets.get(scope);
      if (paths && sources.some((p) => paths.has(p))) result.push(...claims);
    }
    return result;
  };
}

type Consumers = { group: Group; target: Digest; reviews: ReturnType<typeof reviewIndex> };
export function consumersFor({ group, target, reviews }: Consumers) {
  const consumers = new Map<string, Consumer>();
  type Link = { claim: Digest; use: Consumer["use"]; subjects: readonly Subject[] };
  function link({ claim, use, subjects: members }: Link) {
    const id = claim + use;
    const seen = consumers.get(id)?.subjects ?? [];
    const subjects = [...new Set([...seen, ...members.map((m) => m.id)])].sort();
    consumers.set(id, { claim, target, subjects, use });
  }
  for (const { claim, subjects, use, sources } of group.uses) {
    link({ claim: claim.id, use, subjects });
    if (!sources) continue;
    for (const id of reviews({ cell: claim.cell, sources }))
      link({ claim: id, use: "context", subjects });
  }
  return [...consumers.values()];
}
