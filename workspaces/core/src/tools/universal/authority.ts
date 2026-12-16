import { Effect } from "effect";
import type { Inspection } from "../inspection.ts";
import type { PolicyChange } from "../../contracts/index.ts";

function approved(change: PolicyChange) {
  const decision = change.decision;
  return (
    decision &&
    decision.owner === change.baseOwner &&
    decision.from === change.baseRequirement &&
    decision.replaces.includes(change.clause) &&
    decision.successor.length === change.successors.length &&
    change.successors.every((id) => decision.successor.includes(id))
  );
}

export const authority = Effect.fn("tenet.tools.authority")((check: Inspection) =>
  Effect.sync(() => {
    const { id, target, role } = check.item;
    if (role === "repository") return;
    const change = check.changes.find((c) => c.clause === id);
    if (!change) {
      check.gaps.add("Missing policy comparison for " + id);
      return;
    }
    const { missingProjections, obsoleteChecks, lostSubjects, baseOwner, kind } = change;
    const missing = missingProjections.length > 0;
    const loss = lost(change);
    if (!missing && (!loss || approved(change))) return;
    const details = [id + " was " + kind + " under owner " + baseOwner];
    if (missing) details.push("Missing projections " + missingProjections.join(", "));
    if (obsoleteChecks.length) details.push("Obsolete checks " + obsoleteChecks.join(", "));
    if (lostSubjects.length) details.push("Lost coverage for " + lostSubjects.join(", "));
    const risk = "Code can escape a previously required guarantee.";
    check.fail(role === "loss" ? target : "", details.join("\n"), risk, id);
  }),
);
function lost(c: PolicyChange) {
  return (
    c.kind === "deleted" ||
    c.kind === "narrowed" ||
    !c.successors.length ||
    c.lostSubjects.length ||
    c.obsoleteChecks.length
  );
}
