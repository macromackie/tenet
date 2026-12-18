import { Effect } from "effect";
import {
  configure,
  SubmissionSettled,
  type AgentChange,
  type ConversationHandle,
  type ConversationId,
  type Tx,
  type ToolPark,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";

import type { Context } from "@earendil-works/chord/context";
import { fingerprint } from "../snapshot/index.ts";
import {
  decode,
  host,
  problem,
  reduce,
  type ReviewJob,
  type Batch,
  type ChecklistDoc,
  type CheckError,
} from "../check/index.ts";
import { document, detached, apply, type Call } from "./document.ts";
import { writeState } from "./state.ts";
import { deliverDelegate } from "./delivery.ts";
import { handle } from "./handles.ts";
import { op } from "./citations.ts";
import { actions } from "./checklist.ts";
import { inline } from "./inline.ts";
import { batch, batchDeadline, compact, assignmentInput } from "./challenge.ts";
import { kind as rubricKind } from "./rubric-task.ts";
import { Delegate, result } from "./protocol.ts";
import { durable } from "./errors.ts";
import { activate, type Catalog } from "./models.ts";
import type { ReviewOptions } from "./provider.ts";
export type Agents = (assignment: "coordinator" | Batch) => AgentChange;
type Input = ReturnType<typeof assignmentInput>;
type Policy = Catalog & { agent: Agents; options: ReviewOptions };
function live(status: string) {
  return status === "assigned" || status === "reported";
}
function prior(doc: ChecklistDoc, id: ConversationId) {
  const b = doc.batches.find((x) => x.conversation === id);
  return b ? { id, b, doc } : "Missing child assignment";
}
async function reserve(tx: Tx, c: Call, p: Policy, input: Input) {
  const { api, job } = c;
  const old = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
  const draft = await tx.doc(document);
  const saved = draft.assignments[String(api.taskId)];
  const digest = fingerprint(input);
  const doc = detached(draft.state);
  if (old) {
    return saved?.digest === digest ? prior(doc, old.id) : "Conflicting child request";
  }
  const { limits } = p.options;
  const reserve = "proposal" in input ? 0 : Math.ceil(limits.maxSpawns / 8);
  const judges = (await tx.scanTasks({ kind: rubricKind }, 9)).items.length;
  if (doc.batches.length + judges + reserve >= limits.maxSpawns) return "Spawn budget exhausted";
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
  await configure(tx, child.id, p.agent(candidate));
  const b = { ...candidate, conversation: child.id };
  const { doc: next } = reduce(job.plan, job.probes.menu, doc, {
    ...operation,
    command: { kind: "assign", batch: b },
  });
  writeState(draft, next);
  draft.assignments[String(api.taskId)] = { input: "", digest };
  return { id: child.id, b, doc: next };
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
      const reports = doc.decisions.filter((d) => b.reports.includes(d.id));
      const unfinished = b.parts.filter(
        (p) => !reports.some((d) => p.claim === d.part.claim && p.subjects === d.part.subjects),
      );
      const expired = answer === null || unfinished.length > 0;
      const cmd = host(doc.run, { kind: "settleBatch", batch: b.id, answer, expired }, api.now(), [
        "settle",
        api.taskId,
      ]);
      const next = live(b.status) ? (await apply(tx, job, cmd)).doc : doc;

      const proposals = next.proposals.filter(
        (v) => b.reports.includes(v.decision) || v.id === b.proposal,
      );
      return {
        state: next,
        batch: b.id,
        unfinished: unfinished.map((p) => handle(job.plan.claims, p.claim)),
        reports,
        proposals,
        expired,
        reason: sub?.status === "unanswered" ? sub.reason : null,
      };
    }, context),
  );
  if (!child) return yield* problem("No matching child settlement");
  const { state, ...details } = child;
  if (call)
    return yield* deliverDelegate(call, { ...actions(job, state), ...compact(job, details) });
  return result({ batch: child.batch, expired: child.expired });
});
const expire = Effect.fnUntraced(function* (c: Call) {
  const { api, context, job } = c;
  const record = yield* durable(() =>
    api.commit(
      async (tx) => (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0],
      context,
    ),
  );
  if (!record) return yield* problem("Delegation deadline reached. Finish directly.");
  const child = yield* durable(() => api.conversation(record.id, context));
  if (child) yield* durable(() => child.abort(context));
  return yield* settle(job, api, context, undefined, c);
});
const resolveInput = Effect.fnUntraced(function* (raw: unknown, options: ReviewOptions) {
  const request = yield* decode(Delegate, raw);
  if (options.pinWorkerEffort && request.effort !== undefined)
    return yield* problem("Worker effort is pinned. Omit effort.");
  return assignmentInput(request, options.worker.effort);
});
export const delegate = Effect.fn("tenet.review.delegate")(function* (
  c: Call,
  p: Policy,
  raw: unknown,
  nested = false,
): Effect.fn.Return<ToolExecutionResult | ToolPark, CheckError> {
  const { api, context, job } = c;
  const input = yield* resolveInput(raw, p.options);
  const signal = yield* durable(() => api.readSignal(SubmissionSettled, "settled", context));
  if (signal?.kind === "value")
    return yield* settle(job, api, context, signal.value.id, nested ? undefined : c);
  const until = batchDeadline(job.lease);
  if (signal || api.now() >= until) {
    return yield* expire(c);
  }
  yield* activate(p.models, { ...p.options.worker, effort: input.effort }, "worker");
  const created = yield* durable(() => api.commit((tx) => reserve(tx, c, p, input), context));
  if (typeof created === "string") return yield* problem(created);
  if (!created) return { kind: "sleep", until: Math.min(api.now() + 50, until) };
  const packet =
    created.b.submission === null
      ? yield* inline({ ...c, doc: created.doc }, created.b)
      : { content: "" };
  return yield* start(c, p, input, { id: created.id, ...packet }, until);
});
function active(b: Call["batch"], input: Input, prior: number | null) {
  return (
    b &&
    b.effort === input.effort &&
    b.proposal === ("proposal" in input ? input.proposal : null) &&
    live(b.status) &&
    b.submission === prior
  );
}
type Packet = { id: ConversationId } & Effect.Success<ReturnType<typeof inline>>;
async function admit({
  tx,
  c,
  p,
  child,
  created,
  input,
  doc,
}: {
  tx: Tx;
  c: Call;
  p: Policy;
  child: ConversationHandle;
  created: Packet;
  input: Input;
  doc: ChecklistDoc;
}) {
  const { api } = c;
  const draft = await tx.doc(document);
  await Effect.runPromise(
    p.assignments.bind(tx, child.id, {
      role: "worker",
      id: String(api.taskId),
      verification: "proposal" in input,
    }),
  );
  const delivery = created.op && (await apply(tx, c.job, created.op));
  if (delivery && !delivery.reply.ok) return false;
  draft.assignments[String(api.taskId)] = {
    input: created.content,
    digest: fingerprint(input),
  };
  const submission = await child.admit(tx, {
    type: "input",
    requestId: request(api),
    content: created.content,
    notify: { taskId: api.taskId, key: "settled" },
  });
  const next = delivery?.doc ?? doc;
  const batches = next.batches.map((x) => (x.conversation === child.id ? { ...x, submission } : x));
  writeState(draft, { ...next, batches });
  return true;
}
const start = Effect.fnUntraced(function* (
  c: Call,
  p: Policy,
  input: Input,
  created: Packet,
  until: number,
): Effect.fn.Return<ToolExecutionResult | ToolPark, CheckError> {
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
      return admit({ tx, c, p, child, created, input, doc });
    }, context),
  );
  if (!bound) return yield* expire(c);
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
