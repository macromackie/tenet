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
  type Op,
  type ReviewJob,
} from "../../check/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import { durable, unavailable } from "./review-errors.ts";
import { affected } from "./archive-links.ts";
import { reconcile } from "./claim-parts.ts";
import {
  bindSnapshot,
  detached,
  draftState,
  encodeState,
  liveState,
  rememberSeed,
  writeReduction,
} from "./checklist-state.ts";
import { liveBatch, type Call, type Failures } from "./protocol.ts";
import type { Role } from "./tracing.ts";
import { buffered, active, type Observation } from "./buffered-observations.ts";
import { ctx } from "./harness.ts";
type Persisted = {
  background?: Digest[];
  failures?: Failures;
  linkVersion: 3;
  state: JsonValue;
  packet: string | null;
  root: number | null;
  answer: number | null;
  assignments: Record<string, { input: string; digest: string }>;
  calls: Record<string, JsonValue>;
};
export const document = defineDoc<Persisted>({
  kind: "tenet.checklist",
  scope: "session",
  version: 3,
  initial: () => ({
    linkVersion: 3,
    state: null,
    packet: null,
    root: null,
    answer: null,
    assignments: {},
    calls: {},
  }),
  checkpointWhen: (...args) => args[2].deltasSinceBase >= 256,
});
export const bindState = Effect.fnUntraced(function* (
  source: Pick<Harness, "snapshot">,
  context: Context,
  owner: object,
) {
  const saved = yield* durable(() => source.snapshot(document, context));
  if (saved) bindSnapshot(owner, saved.state);
});
export function readState(value: unknown, owner?: object) {
  return Effect.try({ try: () => liveState(value, owner), catch: unavailable });
}
export const snapshot = Effect.fn("tenet.review.snapshot")(function* (h: Harness, owner?: object) {
  const saved = yield* durable(() => h.snapshot(document, ctx));
  if (saved?.linkVersion !== 3) return yield* problem("Unsupported checklist journal");
  return yield* readState(saved.state, owner);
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
  const resumeTargets = yield* durable(() =>
    h.commit(async (tx) => {
      const draft = await tx.doc(document);
      if (draft.state === null) draft.state = encodeState(job.initial);
      const doc = detached(draft.state);
      if (draft.linkVersion !== 3 || !matches(job, doc)) return null;
      rememberSeed(job, doc);
      const pending = new Set(draft.background);
      for (const p of doc.settledProbes) pending.delete(p.target);
      return job.probes.menu.targets
        .filter((t) => !t.required && pending.has(t.id))
        .map((t) => t.id);
    }, ctx),
  );
  if (!resumeTargets) return yield* problem("Review identity mismatch");
  yield* bindState(h, ctx, job);
  return resumeTargets;
});
function inactive(job: ReviewJob, doc: Call["doc"], now: number) {
  return !matches(job, doc) || doc.phase !== "open" || now >= job.lease.deadlineMs;
}
export const authorize = Effect.fnUntraced(function* (
  { job, role }: { job: ReviewJob; role: Role },
  api: ToolExecutionApi,
  context: Context,
) {
  const saved = yield* durable(() => api.snapshot(document, context));
  if (!saved) return yield* unavailable();
  const doc = yield* readState(saved.state, job);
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
      !liveBatch(batch)
    )
      return yield* problem("Inactive assignment");
  }
  return { job, api, context, batch, doc, failures: saved.failures };
});
function ownerId(record?: import("@earendil-works/pi-durable").ConversationRecord) {
  return record?.owner?.taskId;
}

export async function apply(tx: Tx, job: ReviewJob, submitted: Op, call?: Call) {
  const draft = await tx.doc(document);
  const doc = draftState(job, draft.state);
  const op = reconcile(doc, submitted);
  const result = reduce(job.plan, job.probes.menu, doc, op);
  if (result.doc !== doc) {
    const appendEvidence = op.command.kind !== "replay" && op.command.kind !== "observe";
    writeReduction({ owner: job, draft, previous: doc, doc: result.doc, appendEvidence });
  }
  if (call) link(draft, call, op, result);
  return result;
}
function link(draft: Persisted, call: Call, op: Op, result: ReturnType<typeof reduce>) {
  draft.calls[String(call.api.taskId)] = copyJson({
    conversation: op.conversation,
    claims: result.reply.ok ? affected({ doc: result.doc, command: op.command }) : [],
    ids: result.reply.ids,
    call: call.api.callId,
  });
}
async function flush(tx: Tx, requests: readonly Observation[]) {
  const draft = await tx.doc(document);
  const results = new Map<Observation, ReturnType<typeof reduce>>();
  const job = requests[0]?.call.job;
  if (!job) return results;
  const previous = draftState(job, draft.state);
  let doc = previous;
  for (const request of requests) {
    if (!(await active(tx, request))) continue;
    const { op, call } = request;
    const result = reduce(job.plan, job.probes.menu, doc, op);
    doc = result.doc;
    link(draft, call, op, result);
    results.set(request, result);
  }
  if (previous !== doc) writeReduction({ owner: job, draft, previous, doc, appendEvidence: true });
  return results;
}
export const commit = Effect.fn("tenet.review.commit")(function* (
  h: Harness,
  job: ReviewJob,
  op: Op,
) {
  const checked = yield* validate(
    job.project,
    job.plan,
    yield* snapshot(h, job),
    op,
    job.store.get,
  );
  const reply = (yield* durable(() => h.commit((tx) => apply(tx, job, checked), ctx))).reply;
  yield* bindState(h, ctx, job);
  return reply;
});
export const submit = Effect.fn("tenet.review.submit")(function* (call: Call, op: Op) {
  const { job, doc, api, context } = call;
  const checked = yield* validate(job.project, job.plan, doc, op, job.store.get);
  if (
    call.batch &&
    checked.command.kind === "observe" &&
    checked.command.delivery &&
    checked.command.consultations?.every((q) => q.kind !== "probe")
  )
    return yield* buffered(call, checked, flush);
  const result = yield* durable(() => api.commit((tx) => apply(tx, job, checked, call), context));
  yield* bindState(api, context, job);
  return result;
});
const reduceBatch = Effect.fnUntraced(function* (
  job: ReviewJob,
  previous: ChecklistDoc,
  ops: readonly Op[],
) {
  const replies = [];
  let doc = previous;
  for (const op of ops) {
    const checked = yield* validate(job.project, job.plan, doc, op, job.store.get);
    const next = reduce(job.plan, job.probes.menu, doc, reconcile(doc, checked));
    if (!next.reply.ok) return yield* problem(next.reply.errors.join(", "));
    replies.push(next.reply);
    doc = next.doc;
  }
  return { doc, replies };
});
const batch = Effect.fn("tenet.review.batch")(function* (
  h: Pick<Harness, "commit" | "snapshot">,
  context: Context,
  job: ReviewJob,
  ops: readonly Op[],
  background: readonly Digest[] = [],
) {
  const run = Effect.runPromiseWith(yield* Effect.context<never>());
  const result = yield* durable(() =>
    h.commit(async (tx) => {
      const draft = await tx.doc(document);
      const previous = draftState(job, draft.state);
      const reduced = await run(reduceBatch(job, previous, ops));
      if (background.length)
        draft.background = [...new Set([...(draft.background ?? []), ...background])];
      if (previous !== reduced.doc)
        writeReduction({ owner: job, draft, previous, doc: reduced.doc });
      return reduced;
    }, context),
  );
  yield* bindState(h, context, job);
  return result;
}, Effect.uninterruptible);
export function commitBatch(h: Harness, job: ReviewJob, ops: readonly Op[]) {
  return batch(h, ctx, job, ops).pipe(Effect.map((result) => result.replies));
}
export const submitBatch = Effect.fnUntraced(function* (
  call: Call,
  ops: readonly Op[],
  background: readonly Digest[],
) {
  const { doc } = yield* batch(call.api, call.context, call.job, ops, background);
  call.doc = doc;
});
export const watchChecklist = Effect.fn("tenet.review.watch")(function* (
  h: Harness,
  job: ReviewJob,
) {
  const watch = yield* durable(() => h.watchDoc(document, ctx));
  if (!watch) return yield* problem("No checklist watch");
  let last: unknown = watch.value.state;
  const emit = (value: unknown) => readState(value, job).pipe(Effect.flatMap(job.progress.emit));
  yield* emit(watch.value.state);
  watch.start(async (call) => {
    if (call.kind === "failed")
      await Effect.runPromise(snapshot(h, job).pipe(Effect.flatMap(job.progress.emit)));
    else if (!call.retired && call.value.state !== last) {
      last = call.value.state;
      await Effect.runPromise(emit(call.value.state));
    }
  });
  return Effect.gen(function* () {
    const end = yield* durable(() => watch.stop());
    if (end.kind === "failed" || end.kind === "listener_error")
      return yield* problem("Checklist delivery failed");
    const final = yield* snapshot(h, job);
    yield* job.progress.emit(final);
    return final.deliveries ?? [];
  });
});
