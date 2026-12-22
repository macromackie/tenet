import type { AssistantMessage } from "@earendil-works/pi-ai";
import { pendingClaims } from "../agents/pending-groups.ts";
import { availableReport, type ChecklistDoc, type ReviewJob } from "../../check/index.ts";
import type { Accounting } from "./accounting.ts";
import { emptyReserve, headroom, rootTurns } from "./charges.ts";
import { tokens, type Attempt } from "./ledger.ts";
import type { Estimate } from "./estimate.ts";

function awaiting(doc: ChecklistDoc, claims: Map<string, ChecklistDoc["claims"][number]>) {
  let decisions = 0;
  for (const d of doc.decisions) {
    const claim = claims.get(d.part.claim);
    if (claim && availableReport(doc, claim, d)) decisions++;
  }
  return decisions;
}

export function delegated(content: AssistantMessage["content"], doc: ChecklistDoc, job: ReviewJob) {
  const open = pendingClaims(doc);
  const pending = job.plan.claims.filter((c) => c.binding.kind === "semantic" && open.has(c.id));
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  let decisions = awaiting(doc, claims);
  let summaries = 0;
  for (const call of content) {
    if (call.type !== "toolCall" || call.name !== "delegate") continue;
    summaries++;
    const { parts, claims: ids, proposal, rows } = call.arguments;
    if (Array.isArray(parts)) decisions += parts.length;
    else if (Array.isArray(ids)) decisions += ids.length;
    else if (proposal) decisions++;
    else if (Array.isArray(rows))
      decisions += pending.filter((claim) => rows.includes(claim.row)).length;
    else decisions += pending.length;
  }
  return { summaries, decisions };
}

export class Finalization {
  coordinator?: Estimate;
  challenge?: Estimate;

  reserve(attempt: Attempt, estimate: Estimate, accounting: Accounting, reviewing: boolean) {
    const { role, verification } = attempt;
    if (role === "rubric" && !reviewing) return emptyReserve;
    const challenge = this.challenge ?? estimate;
    const coordinator = this.coordinator ?? estimate;
    const root = accounting.root;
    let input = coordinator.input;
    if (root)
      input = root.actual ? tokens(root.actual) : root.reservation.input + root.reservation.output;
    return headroom(
      role,
      { ...coordinator, input },
      { ...challenge, input: Math.max(challenge.input, estimate.input) },
      verification,
      root?.completion,
      rootTurns - accounting.turns,
    );
  }
}
