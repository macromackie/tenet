import { Schema as S } from "effect";
import type { Committed } from "./assessment.ts";
import { Packet } from "./rubric-evidence.ts";

const points = S.NullOr(S.Natural.check(S.isLessThanOrEqualTo(10000)));
export const Score = S.Struct({
  planned: S.Natural,
  decided: S.Natural,
  met: S.Natural,
  missed: S.Natural,
  disputed: S.Natural,
  gaps: S.Natural,
  basisPoints: points,
  lowerBasisPoints: points,
  upperBasisPoints: points,
});
type Vote = { readonly kind: "judgment"; readonly value: 0 | 1 } | { readonly kind: "gap" };
type Result = { readonly value: 0 | 1 | null; readonly reason: string };

export function qualifyVote(packet: Packet, vote: typeof Committed.Type) {
  if (vote.rejection && vote.answer.kind !== "gap") return;
  return { ...vote, ...Packet.qualify(packet, vote.answer) };
}

export function settle(fast?: Vote, decision?: Vote): Result {
  if (fast?.kind !== "judgment" || decision?.kind !== "judgment")
    return { value: null, reason: "Gap" };
  if (![0, 1].includes(fast.value) || ![0, 1].includes(decision.value))
    return { value: null, reason: "Gap" };
  if (fast.value !== decision.value) return { value: null, reason: "Disputed" };
  if (fast.value === 1) return { value: 1, reason: "Met" };
  return { value: 0, reason: "Missed" };
}

export function score(results: readonly Result[]) {
  const planned = results.length;
  const met = results.filter((r) => r.value === 1).length;
  const missed = results.filter((r) => r.value === 0).length;
  const decided = met + missed;
  const disputed = results.filter((r) => r.value === null && r.reason === "Disputed").length;
  const gaps = planned - decided - disputed;
  const points = (count: number) => (planned ? Math.round((10000 * count) / planned) : null);
  const lowerBasisPoints = points(met);
  const upperBasisPoints = points(planned - missed);
  return {
    planned,
    decided,
    met,
    missed,
    disputed,
    gaps,
    basisPoints: planned === decided ? lowerBasisPoints : null,
    lowerBasisPoints,
    upperBasisPoints,
  };
}
export type Score = ReturnType<typeof score>;

export function maintenanceScore(results: readonly (Result & { criterion: string })[]) {
  return score(
    results.filter(
      (r) =>
        !["automation-purpose", "extension-locality", "policy-relevance"].includes(r.criterion),
    ),
  );
}
