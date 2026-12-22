import { Effect } from "effect";
import { reduce, type ChecklistDoc } from "../../check/index.ts";
import { durable } from "../journal/review-errors.ts";
import { document, readState } from "../journal/pi-document.ts";
import { handle, pendingProbes, resolve } from "../journal/handles.ts";
import { actions } from "../inspection/checklist-view.ts";
import { failedClaims, pendingClaims } from "./pending-groups.ts";
import { deliverDelegate, publish } from "../inspection/deliver-result.ts";
import { logical } from "../inspection/results.ts";
import { fingerprint } from "../../snapshot/index.ts";
import { compact } from "./worker-assignment.ts";
import { op } from "../inspection/citations.ts";
import { result, type Call, type Failures, type DelegateRequest } from "../journal/protocol.ts";
import type { ReviewOptions } from "../provider/review-options.ts";

export type Fanout = {
  confirmations: Map<number, (proposal: string) => void>;
  options: ReviewOptions;
};
export type Request = typeof DelegateRequest.Type;
export type Invocation = { c: Call; setup: Fanout };
export type Dispatch = Invocation & {
  input: Request;
  notify: (id: string) => void;
  owners: Set<number>;
  errors: Set<string>;
};
function currentFailures({ c, owners }: Dispatch, failures: Failures) {
  const failed: { claim: string; reason: string; attempts: number; proposal?: string }[] = [];
  const current = new Set<string>();
  for (const [task, failure] of Object.entries(failures)) {
    if (!owners.has(Number(task))) continue;
    for (const id of failure.claims) {
      if (!failure.proposal) {
        current.add(id);
        continue;
      }
      const count = Object.values(failures).filter((f) => f.proposal === failure.proposal).length;
      failed.push({
        claim: handle(c.job.plan.claims, id),
        proposal: failure.proposal,
        reason: failure.reason,
        attempts: count,
      });
    }
  }
  return { current, failed };
}
function gaps(parent: Dispatch, doc: ChecklistDoc, failures: Failures) {
  const { c, input } = parent;
  const { current, failed } = currentFailures(parent, failures);
  const pending = pendingClaims(doc);
  const manual = [];
  const selected = new Set(input.rows);
  for (const [id, failure] of failedClaims(doc, failures)) {
    const rule = resolve(c.job.plan.claims, id);
    if (!rule) continue;
    const entry = { claim: handle(c.job.plan.claims, rule.id), ...failure };
    if (failure.attempts < 2) {
      if (current.has(id)) failed.push(entry);
      continue;
    }
    const skipped = pending.has(id) && (input.selection || selected.has(rule.row));
    if (current.has(id) || skipped) manual.push(entry);
  }
  const unfinished = [...pending].map((id) => handle(c.job.plan.claims, id));
  return { failed, manual, unfinished };
}

function canFinish(c: Call, doc: ChecklistDoc, state: ReturnType<typeof actions>) {
  if ("moreActions" in state || state.pendingProbes.length || doc.phase !== "open") return false;
  const command = { kind: "finish" as const, accept: state.acceptableDecisions, decide: [] };
  const preview = op({ c, command, request: command, step: "preview-finish" });
  const result = reduce(c.job.plan, c.job.probes.menu, doc, preview);
  return result.reply.ok && result.doc.phase === "finishing";
}

function outcome(parent: Dispatch, probes: number, doc: ChecklistDoc, failures: Failures) {
  const { c, owners, errors } = parent;
  const batches = doc.batches.filter((b) => owners.has(b.task));
  const ids = new Set(batches.flatMap((b) => b.reports));
  const decisions = doc.decisions.filter((d) => ids.has(d.id));
  const state = actions(doc, pendingProbes(c.job, doc), 8192);
  const reports = decisions.map(({ id, outcome, part }) => ({
    id,
    outcome,
    claim: handle(c.job.plan.claims, part.claim),
  }));
  const progress = gaps(parent, doc, failures);
  const missing =
    owners.size - batches.length + batches.filter((b) => b.status === "expired").length;
  const complete = !missing && !errors.size && !progress.manual.length;
  const { acceptableDecisions, openProposals, ...status } = state;
  const { unfinished, ...issues } = progress;
  const readyToFinish = complete && canFinish(c, doc, state);
  const data = {
    readyToFinish,
    nextAction: readyToFinish
      ? "If you agree with the outcomes, call finish alone now with accept set to acceptableDecisions."
      : undefined,
    acceptableDecisions,
    openProposals,
    unfinished,
    ...status,
    ...issues,
    complete,
    errors: [...errors],
    missing,
    batches: batches.length,
    probes,
    reportCount: decisions.length,
  };

  const proposals = doc.proposals.filter(
    (p) => ids.has(p.decision) || batches.some((b) => b.proposal === p.id),
  );
  return { data, reports, proposals, decisions, first: batches[0] };
}
function single(input: Request) {
  return !input.selection && !input.rows && !input.partition && !input.probes;
}
export const summary = Effect.fnUntraced(function* (parent: Dispatch, probes: number) {
  const { c, input } = parent;
  const saved = yield* durable(() => c.api.snapshot(document, c.context));
  const doc = yield* readState(saved?.state, c.job);
  const failures = saved?.failures ?? {};
  const { data, reports, proposals, decisions, first } = outcome(parent, probes, doc, failures);
  if (first && single(input)) {
    const acceptable = new Set(data.acceptableDecisions);
    const ready = reports.filter((r) => acceptable.has(r.id));
    const detail = compact(c.job, {
      batch: first.id,
      expired: first.status === "expired",
      reason: failures[String(first.task)]?.reason ?? null,
      unfinished: data.unfinished,
      reports: decisions.filter((d) => first.reports.includes(d.id)),
      proposals,
    });
    return yield* deliverDelegate({ ...c, doc }, { ...data, ready, ...detail });
  }
  const body = {
    ...data,
    reports,
    proposals: proposals.map(({ id, status, claim }) => ({
      id,
      status,
      claim: handle(c.job.plan.claims, claim),
    })),
  };
  if (Buffer.byteLength(JSON.stringify(body)) <= 16000) return result(body);
  const value = yield* logical(body);
  const source = fingerprint(value.data);
  const unfinished = data.unfinished.map((ref) => resolve(c.job.plan.claims, ref)?.id);
  const involved = new Set([...unfinished, ...decisions.map((d) => d.part.claim)]);
  const claims = doc.claims.filter((claim) => involved.has(claim.id));
  return yield* publish(
    { ...c, doc },
    { claims, kind: "delegate", side: "head", source, request: { source } },
    value,
  );
});
