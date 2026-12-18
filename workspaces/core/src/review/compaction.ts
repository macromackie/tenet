import { CompactionTask, hook, ROOT_CONVERSATION_ID } from "@earendil-works/pi-durable";
import { Effect } from "effect";
import { problem, type ChecklistDoc, type ReviewJob, type Batch } from "../check/index.ts";
import type { Role } from "./tracing.ts";
import { document, matches, readState } from "./document.ts";
import { handle, subjects, required } from "./handles.ts";
import { ledger } from "./ledger.ts";
import { charges } from "./charges.ts";
import { framing, generationLimit } from "./estimate.ts";
import { durable } from "./errors.ts";
import type { ReviewOptions } from "./provider.ts";

const windows = {
  coordinator: [48000, 8000],
  reviewer: [32000, 6000],
  challenger: [24000, 4000],
} as const;
export function policy(role: Role, model: { contextWindow: number; maxTokens: number }) {
  const [goal, recent] = windows[role];
  const output = Math.min(generationLimit[role], model.maxTokens);
  const target = Math.min(goal, model.contextWindow - output - framing);
  if (target < 1024 || output < 1) return;
  return {
    enabled: true,
    reserveTokens: model.contextWindow - target,
    backgroundTokens: 0,
    keepRecentTokens: Math.min(recent, Math.floor(target / 4)),
  };
}

function assigned(job: ReviewJob, doc: ChecklistDoc, batch?: Batch) {
  const parts = new Map(batch?.parts.map((p) => [p.claim, p]));
  const work = [];
  for (const c of doc.claims) {
    const part = parts.get(c.id);
    if (batch ? !part : c.settled) continue;
    const members = part ? subjects(job, part.subjects) : undefined;
    work.push({
      claim: handle(job.plan.claims, c.id),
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
function visible(job: ReviewJob, doc: ChecklistDoc, batch?: Batch) {
  const challenges = doc.proposals.filter(
    (p) => p.status === "open" && (!batch || batch.proposal === p.id),
  );
  const primary = new Set(challenges.flatMap((p) => p.primary));
  const triggers = doc.evidence
    .filter((e) => primary.has(e.id) && e.location)
    .map((e) => e.location);
  const conversation = batch?.conversation ?? ROOT_CONVERSATION_ID;
  const pages =
    doc.deliveries?.filter(
      (d) => d.conversation === conversation && d.assignment === (batch?.id ?? null),
    ) ?? [];
  return {
    ...assigned(job, doc, batch),
    challenges: challenges
      .slice(0, 12)
      .map((p) => ({ id: p.id, claim: handle(job.plan.claims, p.claim) })),
    triggers: triggers.slice(0, 4),
    reports: batch?.reports.slice(-12) ?? doc.batches.flatMap((b) => b.reports).slice(-12),
    delivered: pages
      .slice(-12)
      .map((d) => ({ refs: d.refs.slice(0, 6), handle: d.handle, cursor: d.cursor })),
  };
}
function bounded(value: ReturnType<typeof visible>, header: object) {
  const lists = [value.work, value.delivered, value.challenges, value.triggers, value.reports];
  for (;;) {
    const text = JSON.stringify({ ...header, ...value });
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
  return (
    batch?.role === role &&
    !!assignments?.[String(batch.task)] &&
    ["assigned", "reported"].includes(batch.status)
  );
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
