import {
  ROOT_CONVERSATION_ID,
  defineDoc,
  type Harness,
  type Tx,
  type ToolExecutionApi,
} from "@earendil-works/pi-durable";
import { copyJson, type JsonValue } from "@earendil-works/chord/json";
import type { Context } from "@earendil-works/chord/context";
import { Effect } from "effect";
import {
  ChecklistDoc,
  problem,
  reduce,
  validate,
  type Batch,
  type Op,
  type ReviewJob,
} from "../check/index.ts";
import { durable, unavailable } from "./errors.ts";
import { affected } from "./archive-links.ts";
import { reconcile } from "./parts.ts";
import { legacyState, detached, encodeState, writeReduction } from "./state.ts";
export { detached } from "./state.ts";
import type { Role } from "./tracing.ts";
import { ctx } from "./harness.ts";
type Persisted = {
  linkVersion?: 2 | 3;
  state: JsonValue;
  packet: string | null;
  root: number | null;
  answer: number | null;
  reminder?: boolean;
  assignments: Record<string, { input: string; digest: string }>;
  calls: Record<string, JsonValue>;
};
export const document = defineDoc<Persisted>({
  kind: "tenet.checklist",
  scope: "session",
  version: 3,
  migrate: (value) => legacyState(value),
  initial: () => ({
    state: null,
    packet: null,
    root: null,
    answer: null,
    assignments: {},
    calls: {},
  }),
  checkpointWhen: (...args) => args[2].deltasSinceBase >= 32,
});
export function readState(value: unknown) {
  return Effect.try({ try: () => detached(value), catch: unavailable });
}
export const snapshot = Effect.fn("tenet.review.snapshot")(function* (h: Harness) {
  const saved = yield* durable(() => h.snapshot(document, ctx));
  return yield* readState(saved?.state);
});
export function matches(job: ReviewJob, d: ChecklistDoc) {
  return (
    d.identity === job.lease.identity &&
    d.plan === job.plan.id &&
    d.run === job.lease.run &&
    d.activity.deadlineMs === job.lease.deadlineMs
  );
}
export const seed = Effect.fn("tenet.review.seed")(function* (h: Harness, job: ReviewJob) {
  const valid = yield* durable(() =>
    h.commit(async (tx) => {
      const draft = await tx.doc(document);
      if (draft.state === null) {
        draft.state = encodeState(job.initial);
        draft.linkVersion = 3;
      }
      return draft.linkVersion === 3 && matches(job, detached(draft.state));
    }, ctx),
  );
  if (!valid) return yield* problem("Review identity mismatch");
});
export type Call = {
  job: ReviewJob;
  api: ToolExecutionApi;
  context: Context;
  batch: Batch | undefined;
  doc: ChecklistDoc;
};
function inactive(job: ReviewJob, doc: Call["doc"], now: number) {
  return !matches(job, doc) || doc.phase !== "open" || now >= job.lease.deadlineMs;
}
export const authorize = Effect.fnUntraced(function* (
  { job, role }: { job: ReviewJob; role: Role },
  api: ToolExecutionApi,
  context: Context,
) {
  const saved = yield* durable(() => api.snapshot(document, context));
  const doc = yield* readState(saved?.state);
  if (inactive(job, doc, api.now())) return yield* problem("Inactive session");
  const batch = doc.batches.find((b) => b.conversation === api.conversationId);
  if (role === "coordinator") {
    if (api.conversationId !== ROOT_CONVERSATION_ID) return yield* problem("Not coordinator");
  } else {
    const owner = yield* durable(() =>
      api.commit((tx) => tx.conversation(api.conversationId), context),
    );
    if (
      !batch ||
      batch.role !== role ||
      batch.task !== ownerId(owner) ||
      batch.deadlineMs <= api.now() ||
      !["assigned", "reported"].includes(batch.status)
    )
      return yield* problem("Inactive assignment");
  }
  return { job, api, context, batch, doc };
});
function ownerId(record?: import("@earendil-works/pi-durable").ConversationRecord) {
  return record?.owner?.taskId;
}

export async function apply(tx: Tx, job: ReviewJob, submitted: Op, call?: Call) {
  const draft = await tx.doc(document);
  const doc = detached(draft.state);
  const op = reconcile(doc, submitted);
  const result = reduce(job.plan, job.probes.menu, doc, op);
  if (result.doc !== doc) writeReduction({ draft, previous: doc, doc: result.doc });
  if (call)
    draft.calls[String(call.api.taskId)] = copyJson({
      conversation: op.conversation,
      claims: affected(result.doc, { op, reply: result.reply, call: call.api.callId }),
      ids: result.reply.ids,
      call: call.api.callId,
    });
  return result;
}
export const commit = Effect.fn("tenet.review.commit")(function* (
  h: Harness,
  job: ReviewJob,
  op: Op,
) {
  const checked = yield* validate(job.project, job.plan, yield* snapshot(h), op, job.store.get);
  return (yield* durable(() => h.commit((tx) => apply(tx, job, checked), ctx))).reply;
});
export const submit = Effect.fn("tenet.review.submit")(function* (call: Call, op: Op) {
  const { job, doc, api, context } = call;
  const checked = yield* validate(job.project, job.plan, doc, op, job.store.get);
  return yield* durable(() => api.commit((tx) => apply(tx, job, checked, call), context));
});
export const watchChecklist = Effect.fn("tenet.review.watch")(function* (
  h: Harness,
  job: ReviewJob,
) {
  const watch = yield* durable(() => h.watchDoc(document, ctx));
  if (!watch) return yield* problem("No checklist watch");
  const emit = (value: unknown) => readState(value).pipe(Effect.flatMap(job.progress.emit));
  yield* emit(watch.value.state);
  watch.start(async (call) => {
    if (call.kind === "failed")
      await Effect.runPromise(snapshot(h).pipe(Effect.flatMap(job.progress.emit)));
    else if (!call.retired) await Effect.runPromise(emit(call.value.state));
  });
  return Effect.gen(function* () {
    const end = yield* durable(() => watch.stop());
    if (end.kind === "failed" || end.kind === "listener_error")
      return yield* problem("Checklist delivery failed");
    const final = yield* snapshot(h);
    yield* job.progress.emit(final);
    return final.deliveries ?? [];
  });
});
