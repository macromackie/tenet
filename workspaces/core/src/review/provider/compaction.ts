import { liveBatch } from "../journal/protocol.ts";
import { CompactionTask, hook, ROOT_CONVERSATION_ID } from "@earendil-works/pi-durable";
import { Effect } from "effect";
import { problem, type ChecklistDoc, type ReviewJob, type Batch } from "../../check/index.ts";
import type { Role } from "../journal/tracing.ts";
import { document, matches, readState } from "../journal/pi-document.ts";
import { handle, subjects, required } from "../journal/handles.ts";
import { ledger } from "./ledger.ts";
import { charges } from "./charges.ts";
import { framing, generationLimit } from "./estimate.ts";
import { durable, redact } from "../journal/review-errors.ts";
import type { ReviewOptions } from "./review-options.ts";

const windows = {
  coordinator: [320_000, 0.7, 8000],
  worker: [256_000, 0.65, 6000],
} as const;
export function policy(role: Role, model: { contextWindow: number; maxTokens: number }) {
  const [goal, fraction, recent] = windows[role];
  const output = Math.min(generationLimit[role], model.maxTokens);
  const usable = model.contextWindow - output - framing;
  const target = Math.min(goal, Math.floor(usable * fraction));
  if (target < 1024 || output < 1) return;
  return {
    enabled: true,
    reserveTokens: model.contextWindow - target,
    backgroundTokens: 0,
    keepRecentTokens: Math.min(recent, Math.floor(target / 4)),
  };
}

function assigned(job: ReviewJob, doc: ChecklistDoc, batch?: Batch) {
  const reported = new Set(
    doc.decisions
      .filter((d) => batch?.reports.includes(d.id))
      .map((d) => d.part.claim + "/" + d.part.subjects),
  );
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  const work = [];
  const parts =
    batch?.parts ??
    doc.claims.filter((c) => !c.settled).map((c) => ({ claim: c.id, subjects: c.subjects }));
  for (const part of parts) {
    const c = claims.get(part.claim);
    if (!c || reported.has(part.claim + "/" + part.subjects)) continue;
    const members = batch ? subjects(job, part.subjects) : undefined;
    work.push({
      claim: handle(job.plan.claims, c.id),
      clause: c.clause,
      version: c.version,
      attempt: c.attempt,
      receipts: c.receipts.slice(-2),
      required: required(job, c).slice(0, 6),
      subjects: members?.slice(0, 3),
      count: members?.length,
    });
  }
  return { pending: work.length, work: work.slice(0, 32) };
}
function localPages(doc: ChecklistDoc, batch?: Batch) {
  const conversation = batch?.conversation ?? ROOT_CONVERSATION_ID;
  const assignment = batch?.id ?? null;
  return (doc.deliveries ?? []).filter(
    (d) => d.conversation === conversation && d.assignment === assignment,
  );
}
function delivered(job: ReviewJob, doc: ChecklistDoc, batch?: Batch) {
  const queries = new Map(doc.consultations?.map((q) => [q.id, q]));
  const evidence = new Map(doc.evidence.map((e) => [e.id, e]));
  const attempts = new Map(doc.claims.map((c) => [c.id, c.attempt]));
  const pages = [];
  for (const d of localPages(doc, batch).slice(-64)) {
    const id = d.consultations[0];
    const q = id && queries.get(id);
    if (!q || q.claims.some((p) => attempts.get(p.claim) !== p.attempt)) continue;
    const refs = d.refs.slice(0, 12).map((id) => {
      const loc = evidence.get(id)?.location;
      return loc ? [id, loc.path, loc.line, loc.endLine] : id;
    });
    pages.push({
      claims: q.claims.slice(0, 8).map((p) => handle(job.plan.claims, p.claim)),
      kind: q.kind,
      side: q.side,
      path: q.path,
      search: q.search,
      outcome: q.outcome,
      refs,
      handle: d.handle,
      cursor: d.cursor,
    });
  }
  return pages.reverse();
}
function visible(job: ReviewJob, doc: ChecklistDoc, batch?: Batch) {
  const challenges = doc.proposals.filter(
    (p) => p.status === "open" && (!batch || batch.proposal === p.id),
  );
  const primary = new Set(challenges.flatMap((p) => p.primary));
  const triggers = doc.evidence
    .filter((e) => primary.has(e.id) && e.location)
    .map((e) => e.location);
  const ids = new Set(batch?.reports ?? doc.batches.flatMap((b) => b.reports));
  const reports = doc.decisions
    .filter((d) => ids.has(d.id))
    .slice(-32)
    .reverse()
    .map((d) => ({
      id: d.id,
      claim: handle(job.plan.claims, d.part.claim),
      outcome: d.outcome,
      refs: d.refs.slice(0, 6),
    }));
  return {
    ...assigned(job, doc, batch),
    challenges: batch
      ? []
      : challenges.slice(0, 12).map((p) => ({ id: p.id, claim: handle(job.plan.claims, p.claim) })),
    triggers: triggers.slice(0, 4),
    reports,
    delivered: delivered(job, doc, batch),
  };
}
function bounded(value: ReturnType<typeof visible>, header: object) {
  const lists = [value.work, value.delivered, value.challenges, value.triggers, value.reports];
  for (;;) {
    const text = redact(JSON.stringify({ ...header, ...value }));
    if (Buffer.byteLength(text) <= 10000) return text;
    const longest = lists.reduce((a, b) =>
      JSON.stringify(a).length >= JSON.stringify(b).length ? a : b,
    );
    if (!longest.length) return JSON.stringify(header);
    longest.pop();
  }
}
function authorized(
  role: Role,
  conversation: number,
  batch: Batch | undefined,
  assignments?: Record<string, unknown>,
) {
  if (role === "coordinator") return conversation === ROOT_CONVERSATION_ID && !batch;
  return batch?.role === role && !!assignments?.[String(batch.task)] && liveBatch(batch);
}

export function compact(job: ReviewJob, role: Role, limits: ReviewOptions["limits"]) {
  return hook(CompactionTask, {
    beforeCompact({ firstKept }, api, context) {
      return Effect.runPromise(
        Effect.gen(function* () {
          const saved = yield* durable(() => api.snapshot(document, context));
          const doc = yield* readState(saved?.state);
          const book = yield* durable(() => api.snapshot(ledger, context));
          const batch = doc.batches.find((b) => b.conversation === api.conversationId);
          const valid = authorized(role, api.conversationId, batch, saved?.assignments);
          if (
            !valid ||
            !matches(job, doc) ||
            doc.phase !== "open" ||
            !book ||
            book.deadline !== job.lease.deadlineMs
          )
            return yield* problem("Missing primary compaction state", "journal");
          const spend = charges(book);
          const remaining = {
            tokens: Math.max(0, limits.maxTokens - spend.tokens),
            usd: Math.max(0, limits.maxUsd - spend.usd),
            calls: Math.max(0, limits.maxCalls - spend.requests),
          };
          const header = {
            scope: job.plan.scope,
            role,
            batch: batch?.id,
            version: doc.version,
            remaining,
            deadlineMs: book.deadline,
          };
          const text = bounded(visible(job, doc, batch), header);
          const key = ["tenet", firstKept, doc.version, doc.operations.length, spend.requests].join(
            ".",
          );
          const summary = yield* durable(() => api.memo(key, text, context));
          return { kind: "summary" as const, summary };
        }),
        { signal: context.abortSignal },
      );
    },
  });
}
