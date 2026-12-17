import { calculateRatchet } from "../contracts/index.ts";
import type { Inspection } from "./inspection.ts";
export function ceiling(check: Inspection, actual: number, nominal: 300 | 50) {
  const { ratchet, role } = check.item;
  if (role !== "production") {
    check.gaps.add("Unexpected role for " + check.item.id);
    return null;
  }
  if (!ratchet) {
    check.size = actual;
    return nominal;
  }
  const evidence = ratchet.evidence;
  if (
    evidence.actual !== actual ||
    evidence.nominal !== nominal ||
    ratchet.outcome === "unverified"
  ) {
    check.gaps.add("Missing or inconsistent ceiling evidence for " + check.item.id);
    return null;
  }
  const verified = calculateRatchet(evidence);
  if (verified.evidence.allowed !== evidence.allowed || verified.outcome !== ratchet.outcome) {
    check.gaps.add("Inconsistent ratchet for " + check.item.id);
    return null;
  }
  return verified.evidence.allowed;
}
