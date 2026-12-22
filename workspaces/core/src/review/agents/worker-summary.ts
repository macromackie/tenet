import { Effect } from "effect";
import { reduce, type ChecklistDoc } from "../../check/index.ts";
import { durable } from "../journal/review-errors.ts";
import { document, readState } from "../journal/pi-document.ts";
import { handle, pendingProbes, resolve } from "../journal/handles.ts";
import { acceptableIds, actions } from "../inspection/checklist-view.ts";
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
  retry: (claim: string) => void;
  owners: Set<number>;
  errors: Set<string>;
};
function currentFailures(parent: Dispatch, failures: Failures, reported: Set<string>) {
  const { c, owners } = parent;
  const errors = new Set(parent.errors);
  const recovered = new Set<number>();
  const failed: { claim: string; reason: string; attempts: number; proposal?: string }[] = [];
  const current = new Set<string>();
  for (const [task, failure] of Object.entries(failures)) {
    if (!owners.has(Number(task))) continue;
    const missing = failure.claims.filter((id) => failure.proposal || !reported.has(id));
    if (failure.claims.length && !missing.length) {
      recovered.add(Number(task));
      continue;
    }
    errors.add(failure.reason);
    for (const id of missing) {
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
  return { current, failed, recovered, errors };
}
function gaps(parent: Dispatch, doc: ChecklistDoc, failures: Failures, reported: Set<string>) {
  const { c, input } = parent;
  const { current, failed, recovered, errors } = currentFailures(parent, failures, reported);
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
  return { failed, manual, unfinished, recovered, errors };
}

function canFinish(c: Call, doc: ChecklistDoc, state: ReturnType<typeof actions>) {
  if (state.pendingProbes.length || doc.phase !== "open") return false;
  const command = { kind: "finish" as const, accept: acceptableIds(doc), decide: [] };
  const preview = op({ c, command, request: command, step: "preview-finish" });
  const result = reduce(c.job.plan, c.job.probes.menu, doc, preview);
  return result.reply.ok && result.doc.phase === "finishing";
}

function outcome(parent: Dispatch, probes: number, doc: ChecklistDoc, failures: Failures) {
  const { c, owners } = parent;
  const batches = doc.batches.filter((b) => owners.has(b.task));
  const ids = new Set(batches.flatMap((b) => b.reports));
  const decisions = doc.decisions.filter((d) => ids.has(d.id));
  const state = actions(doc, pendingProbes(c.job, doc), 8192);
  const reports = decisions.map(({ id, outcome, part }) => ({
    id,
    outcome,
    claim: handle(c.job.plan.claims, part.claim),
  }));
  const reported = new Set(decisions.filter((d) => !d.proposal).map((d) => d.part.claim));
  const { recovered, errors, ...progress } = gaps(parent, doc, failures, reported);
  const missing =
    owners.size -
    batches.length +
    batches.filter((b) => b.status === "expired" && !recovered.has(b.task)).length;
  const complete = !missing && !errors.size && !progress.manual.length;
  const { acceptableDecisions, openProposals, ...status } = state;
  const { unfinished, ...issues } = progress;
  const readyToFinish = complete && canFinish(c, doc, state);
  const data = {
    readyToFinish,
    nextAction: readyToFinish
      ? "moreActions" in state
        ? "If you agree with the outcomes, call finish({acceptAll:true}) alone now."
        : "If you agree with the outcomes, call finish alone now with accept set to acceptableDecisions or acceptAll:true."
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
  const first = batches[0];
  const failure = first && !recovered.has(first.task) ? failures[String(first.task)] : undefined;
  return { data, reports, proposals, decisions, first, failure };
}
function single(input: Request) {
  return !input.selection && !input.rows && !input.partition && !input.probes;
}
export const summary = Effect.fnUntraced(function* (parent: Dispatch, probes: number) {
  const { c, input } = parent;
  const saved = yield* durable(() => c.api.snapshot(document, c.context));
  const doc = yield* readState(saved?.state, c.job);
  const failures = saved?.failures ?? {};
  const review = outcome(parent, probes, doc, failures);
  const { data, reports, proposals, decisions, first, failure } = review;
  if (first && single(input)) {
    const acceptable = new Set(data.acceptableDecisions);
    const ready = reports.filter((r) => acceptable.has(r.id));
    const detail = compact(c.job, {
      batch: first.id,
      expired: first.status === "expired" && !!failure,
      reason: failure?.reason ?? null,
      unfinished: data.unfinished,
      reports: decisions.filter((d) => d.proposal === first.proposal),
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
