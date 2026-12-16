import { Effect } from "effect";
import {
  configure,
  SubmissionSettled,
  type AgentChange,
  type Tx,
  type ToolPark,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";

import type { Context } from "@earendil-works/chord/context";
import { fingerprint } from "../snapshot/index.ts";
import { decode, host, problem, reduce, type ReviewJob, type CheckError } from "../check/index.ts";
import { document, detached, apply, type Call } from "./document.ts";
import { writeState } from "./state.ts";
import { deliverDelegate } from "./delivery.ts";
import { handle } from "./handles.ts";
import { op } from "./citations.ts";
import { assignment, batch } from "./challenge.ts";
import { Delegate, result } from "./protocol.ts";
import { durable } from "./errors.ts";
import type { Role } from "./tracing.ts";
import { activate, type Catalog } from "./models.ts";
import type { ReviewOptions } from "./provider.ts";
export type Agents = (role: Role, tier?: "standard" | "fast") => AgentChange;
type Input = typeof Delegate.Type;
type Policy = Catalog & { agent: Agents; options: ReviewOptions };
function live(status: string) {
  return status === "assigned" || status === "reported";
}
async function reserve(tx: Tx, c: Call, p: Policy, input: Input) {
  const { api, job } = c;
  const old = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
  const draft = await tx.doc(document);
  const saved = draft.assignments[String(api.taskId)];
  const digest = fingerprint(input);
  if (old)
    return saved?.digest === digest
      ? { id: old.id, input: saved.input }
      : "Conflicting child request";
  const doc = detached(draft.state);
  const { limits } = p.options;
  const reserve = input.role === "reviewer" ? Math.ceil(limits.maxSpawns / 8) : 0;
  if (doc.batches.length + reserve >= limits.maxSpawns) return "Spawn budget exhausted";
  if (doc.batches.filter((b) => live(b.status)).length >= limits.maxConcurrency) return null;
  const candidate = batch(job, doc, input, api.taskId, Number.MAX_SAFE_INTEGER);
  if (!candidate) return "Unknown claim";
  const operation = op({ c, command: { kind: "assign", batch: candidate }, request: input });
  const check = reduce(job.plan, job.probes.menu, doc, operation);
  if (!check.reply.ok) {
    writeState(draft, check.doc);
    return check.reply.errors.join(", ");
  }
  const child = await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } });
  await configure(
    tx,
    child.id,
    p.agent(input.role, input.role === "reviewer" ? input.tier : "standard"),
  );
  const b = { ...candidate, conversation: child.id };
  const { doc: next } = reduce(job.plan, job.probes.menu, doc, {
    ...operation,
    command: { kind: "assign", batch: b },
  });
  writeState(draft, next);
  const content = assignment(job, doc, b);
  draft.assignments[String(api.taskId)] = { input: content, digest };
  return { id: child.id, input: content };
}
function request(api: ToolExecutionApi) {
  return "tenet-child-" + api.taskId;
}
export const settle = Effect.fn("tenet.review.settle")(function* (
  job: ReviewJob,
  api: ToolExecutionApi,
  context: Context,
  signal?: number,
  call?: Call,
) {
  const child = yield* durable(() =>
    api.commit(async (tx) => {
      const record = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
      if (!record) return;
      const sub = await tx.submissionByRequest(record.id, request(api));
      const draft = await tx.doc(document);
      const doc = detached(draft.state);
      const b = doc.batches.find((x) => x.task === api.taskId && x.conversation === record.id);
      if (!b || !matches(api, sub, signal, b.submission)) return;
      const answer = answerId(sub);
      const expired = answer === null || !b.reports.length;
      const cmd = host(doc.run, { kind: "settleBatch", batch: b.id, answer, expired }, api.now(), [
        "settle",
        api.taskId,
      ]);
      const next = live(b.status) ? (await apply(tx, job, cmd)).doc : doc;
      const reports = expired ? [] : next.decisions.filter((d) => b.reports.includes(d.id));
      const proposals = next.proposals.filter(
        (v) => b.reports.includes(v.decision) || v.id === b.proposal,
      );
      return {
        batch: b.id,
        reports,
        proposals,
        expired,
        reason: sub?.status === "unanswered" ? sub.reason : null,
      };
    }, context),
  );
  if (!child) return yield* problem("No matching child settlement");
  const summary = compact(job, child);
  if (call) return yield* deliverDelegate(call, summary);
  return result(
    summary,
    child.reports.map((d) => d.id),
  );
});
export const delegate = Effect.fn("tenet.review.delegate")(function* (
  c: Call,
  p: Policy,
  raw: unknown,
): Effect.fn.Return<ToolExecutionResult | ToolPark, CheckError> {
  const { api, context, job } = c;
  const input = yield* decode(Delegate, raw);
  const signal = yield* durable(() => api.readSignal(SubmissionSettled, "settled", context));
  if (signal?.kind === "value") return yield* settle(job, api, context, signal.value.id, c);
  const until = job.lease.deadlineMs;
  if (signal?.kind === "expired" || api.now() >= until)
    return yield* settle(job, api, context, undefined, c);
  const role = input.role === "reviewer" ? (input.tier ?? "fast") : "challenger";
  yield* activate(p.models, p.options[role], role);
  const created = yield* durable(() => api.commit((tx) => reserve(tx, c, p, input), context));
  if (typeof created === "string") return yield* problem(created);
  if (!created) return { kind: "sleep", until: Math.min(api.now() + 50, until) };
  return yield* start(c, p, input, created, until);
});
function active(b: Call["batch"], input: Input, prior: number | null) {
  return b && b.role === input.role && live(b.status) && b.submission === prior;
}
const start = Effect.fnUntraced(function* (
  c: Call,
  p: Policy,
  input: Input,
  created: { id: import("@earendil-works/pi-durable").ConversationId; input: string },
  until: number,
): Effect.fn.Return<ToolPark, CheckError> {
  const { api, context } = c;
  const child = yield* durable(() => api.conversation(created.id, context));
  if (!child) return yield* problem("Missing assigned conversation");
  const bound = yield* durable(() =>
    api.commit(async (tx) => {
      const owner = await tx.conversation(child.id);
      const existing = await tx.submissionByRequest(child.id, request(api));
      const draft = await tx.doc(document);
      const doc = detached(draft.state);
      const b = doc.batches.find((x) => x.task === api.taskId && x.conversation === child.id);
      if (owner?.owner?.taskId !== api.taskId || doc.phase !== "open" || api.now() >= until)
        return false;
      if (!active(b, input, existing?.id ?? null)) return false;
      if (existing) return notified(api, existing);
      await Effect.runPromise(
        p.assignments.bind(tx, child.id, { role: input.role, id: String(api.taskId) }),
      );
      const submission = await child.admit(tx, {
        type: "input",
        requestId: request(api),
        content: created.input,
        notify: { taskId: api.taskId, key: "settled" },
      });
      const batches = doc.batches.map((x) => (x === b ? { ...b, submission } : x));
      writeState(draft, { ...doc, batches });
      return true;
    }, context),
  );
  if (!bound) return yield* problem("Invalid child submission binding");
  return {
    kind: "sleep",
    until,
    signals: [SubmissionSettled.key("settled")],
    checkpoint: { childId: child.id },
  };
});

function notified(
  api: ToolExecutionApi,
  sub: import("@earendil-works/pi-durable").SubmissionRecord,
) {
  return sub.type === "input" && sub.notify?.taskId === api.taskId && sub.notify.key === "settled";
}
function matches(
  api: ToolExecutionApi,
  sub: import("@earendil-works/pi-durable").SubmissionRecord | undefined,
  signal: number | undefined,
  saved: number | null,
) {
  return (
    signal === undefined || (!!sub && signal === sub.id && saved === sub.id && notified(api, sub))
  );
}

function answerId(sub?: import("@earendil-works/pi-durable").SubmissionRecord) {
  return sub?.type === "input" && sub.status === "done" ? sub.answer : null;
}

function compact(
  job: ReviewJob,
  child: {
    batch: string;
    reports: readonly import("../check/index.ts").Decision[];
    proposals: readonly import("../check/index.ts").Proposal[];
    expired: boolean;
    reason: unknown;
  },
) {
  const reports = child.reports.map(
    ({ id, part, outcome, reason, refs, counterexample, defects }) => ({
      id,
      claim: handle(job.plan.claims, part.claim),
      outcome,
      reason,
      refs,
      counterexample,
      defects,
    }),
  );
  const proposals = child.proposals.map(({ id, claim, status, decision }) => ({
    id,
    claim: handle(job.plan.claims, claim),
    status,
    decision,
  }));
  return { ...child, reports, proposals };
}
