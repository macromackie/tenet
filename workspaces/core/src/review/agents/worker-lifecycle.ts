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
import { fingerprint } from "../../snapshot/index.ts";
import {
  decode,
  problem,
  reduce,
  type Batch,
  type ChecklistDoc,
  type CheckError,
} from "../../check/index.ts";
import { document, bindState } from "../journal/pi-document.ts";
import { draftState, writeReduction } from "../journal/checklist-state.ts";
import { fanout, atCapacity } from "./dispatch-workers.ts";
import type { Fanout } from "./worker-summary.ts";
import { op } from "../inspection/citations.ts";
import { inline } from "./inline.ts";
import { batch, batchDeadline, assignmentInput } from "./worker-assignment.ts";
import { kind as rubricKind } from "./rubric-task.ts";
import { liveBatch, Delegate, DelegateRequest, type Call } from "../journal/protocol.ts";
import { durable } from "../journal/review-errors.ts";
import { activate } from "../provider/model-catalog.ts";
import type { Catalog } from "../provider/guard-stream.ts";
import type { ReviewOptions } from "../provider/review-options.ts";
import { request, expire, settle, notified } from "./settle-worker.ts";

export type Agents = (assignment: "coordinator" | Batch) => AgentChange;
type Input = ReturnType<typeof assignmentInput>;
type Policy = Catalog & { agent: Agents; options: ReviewOptions };
type ReservedChild = { id: ConversationId; batch: Batch; doc: ChecklistDoc };
type Reservation =
  | { kind: "rejected"; reason: string }
  | { kind: "waiting" }
  | { kind: "reserved"; child: ReservedChild };

function prior(doc: ChecklistDoc, id: ConversationId): Reservation {
  const batch = doc.batches.find((item) => item.conversation === id);
  if (!batch) return { kind: "rejected", reason: "Missing child assignment" };
  return { kind: "reserved", child: { id, batch, doc } };
}

async function createChild(tx: Tx, api: ToolExecutionApi, before: ChecklistDoc, doc: ChecklistDoc) {
  const assigned = doc.batches[before.batches.length];
  if (!assigned) return Promise.reject(problem("Missing child assignment"));
  const { id } = await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } });
  if (!Number.isSafeInteger(id) || id <= 1 || before.batches.some((b) => b.conversation === id))
    return Promise.reject(problem("Invalid child ID"));
  // The operation digest binds the request. Only the appended batch stores Pi's new ID.
  const batch = { ...assigned, conversation: id };
  return { id, batch, doc: { ...doc, batches: doc.batches.with(-1, batch) } };
}
async function reserve(tx: Tx, c: Call, policy: Policy, input: Input): Promise<Reservation> {
  const { api, job } = c;
  const old = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
  const draft = await tx.doc(document);
  const doc = draftState(job, draft.state);
  if (old) {
    const saved = draft.assignments[String(api.taskId)];
    if (saved?.digest !== fingerprint(input))
      return { kind: "rejected", reason: "Conflicting child request" };
    return prior(doc, old.id);
  }
  const { limits } = policy.options;
  const confirmationSlots = "proposal" in input ? 0 : Math.ceil(limits.maxSpawns / 8);
  const judges = (await tx.scanTasks({ kind: rubricKind }, 9)).items.length;
  if (doc.batches.length + judges + confirmationSlots >= limits.maxSpawns)
    return { kind: "rejected", reason: "Spawn budget exhausted" };
  if (atCapacity(doc, limits.maxConcurrency, "proposal" in input)) return { kind: "waiting" };
  const candidate = batch(job, doc, input, api.taskId, Number.MAX_SAFE_INTEGER);
  if (!candidate) return { kind: "rejected", reason: "Unknown claim" };
  const operation = op({ c, command: { kind: "assign", batch: candidate }, request: input });
  const check = reduce(job.plan, job.probes.menu, doc, operation);
  if (!check.reply.ok) {
    if (check.doc !== doc) writeReduction({ owner: job, draft, previous: doc, doc: check.doc });
    return { kind: "rejected", reason: check.reply.errors.join(", ") };
  }
  const child = await createChild(tx, api, doc, check.doc);
  await configure(tx, child.id, policy.agent(child.batch));
  writeReduction({ owner: job, draft, previous: doc, doc: child.doc, appendEvidence: true });
  draft.assignments[String(api.taskId)] = { input: "", digest: operation.args };
  return { kind: "reserved", child };
}
export const delegate = Effect.fn("tenet.review.delegate")(function* (
  c: Call,
  setup: Fanout,
  raw: unknown,
) {
  const input = yield* decode(DelegateRequest, raw);
  const { claims, parts, proposal, rows, selection } = input;
  if ([claims, parts, proposal, rows, selection].filter(Boolean).length !== 1)
    return yield* problem("Choose exactly one of claims, parts, proposal, rows or selection");
  if (input.effort && setup.options.pinWorkerEffort)
    return yield* problem("Worker effort is pinned. Omit effort.");
  return yield* fanout({ c, setup, input });
});

export const dispatchWorker = Effect.fn("tenet.review.dispatch")(function* (
  c: Call,
  policy: Policy,
  raw: unknown,
): Effect.fn.Return<ToolExecutionResult | ToolPark, CheckError> {
  const { api, context, job } = c;
  const input = assignmentInput(yield* decode(Delegate, raw), policy.options.worker.effort);
  const signal = yield* durable(() => api.readSignal(SubmissionSettled, "settled", context));
  if (signal?.kind === "value") return yield* settle(job, api, context, signal.value.id);
  const until = batchDeadline(job.lease);
  if (signal || api.now() >= until) return yield* expire(c);
  yield* activate(policy.models, { ...policy.options.worker, effort: input.effort }, "worker");
  return yield* prepare(c, policy, input, until).pipe(
    Effect.onError(() => settle(job, api, context, "unsubmitted").pipe(Effect.ignore)),
  );
});
const prepare = Effect.fnUntraced(function* (
  c: Call,
  policy: Policy,
  input: Input,
  until: number,
): Effect.fn.Return<ToolExecutionResult | ToolPark, CheckError> {
  const { api, context } = c;
  const reservation = yield* durable(() =>
    api.commit((tx) => reserve(tx, c, policy, input), context),
  );
  if (reservation.kind === "rejected") return yield* problem(reservation.reason);
  if (reservation.kind === "waiting")
    return { kind: "sleep", until: Math.min(api.now() + 50, until) };

  const { id, doc, batch } = reservation.child;
  const [child, packet] = yield* Effect.all(
    [
      durable(() => api.conversation(id, context)),
      batch.submission === null ? inline({ ...c, doc }, batch) : Effect.succeed({ content: "" }),
    ],
    { concurrency: 2 },
  );
  if (!child) return yield* problem("Missing assigned conversation");
  return yield* start(c, policy, input, { child, ...packet }, until);
});
function active(b: Call["batch"], input: Input, prior: number | null) {
  return (
    b &&
    b.effort === input.effort &&
    b.proposal === ("proposal" in input ? input.proposal : null) &&
    liveBatch(b) &&
    b.submission === prior
  );
}
type Packet = { child: ConversationHandle } & Effect.Success<ReturnType<typeof inline>>;
async function admit({
  tx,
  c,
  policy,
  child,
  packet,
  input,
  doc,
}: {
  tx: Tx;
  c: Call;
  policy: Policy;
  child: ConversationHandle;
  packet: Packet;
  input: Input;
  doc: ChecklistDoc;
}) {
  const { api } = c;
  const draft = await tx.doc(document);
  await Effect.runPromise(
    policy.assignments.bind(tx, child.id, {
      role: "worker",
      id: String(api.taskId),
      verification: "proposal" in input,
    }),
  );
  draft.assignments[String(api.taskId)] = {
    input: packet.content,
    digest: fingerprint(input),
  };
  const submission = await child.admit(tx, {
    type: "input",
    requestId: request(api),
    content: packet.content,
    notify: { taskId: api.taskId, key: "settled" },
  });
  const batches = doc.batches.map((x) => (x.conversation === child.id ? { ...x, submission } : x));
  writeReduction({ owner: c.job, draft, previous: doc, doc: { ...doc, batches } });
}
const start = Effect.fnUntraced(function* (
  c: Call,
  policy: Policy,
  input: Input,
  packet: Packet,
  until: number,
): Effect.fn.Return<ToolExecutionResult | ToolPark, CheckError> {
  const { api, context } = c;
  const { child } = packet;
  const bound = yield* durable(() =>
    api.commit(async (tx) => {
      const owner = await tx.conversation(child.id);
      const existing = await tx.submissionByRequest(child.id, request(api));
      const draft = await tx.doc(document);
      const doc = draftState(c.job, draft.state);
      const b = doc.batches.find((x) => x.task === api.taskId && x.conversation === child.id);
      if (owner?.owner?.taskId !== api.taskId || doc.phase !== "open" || api.now() >= until)
        return false;
      if (!active(b, input, existing?.id ?? null)) return false;
      if (existing) return notified(api, existing);
      await admit({ tx, c, policy, child, packet, input, doc });
      return true;
    }, context),
  );
  if (!bound) return yield* problem("Worker assignment is no longer active");
  yield* bindState(api, context, c.job);
  return {
    kind: "sleep",
    until,
    signals: [SubmissionSettled.key("settled")],
    checkpoint: { childId: child.id },
  };
});
