import { Effect } from "effect";
import type { SubmissionRecord, ToolExecutionApi } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { host, problem, type ReviewJob } from "../../check/index.ts";
import { document, bindState, apply } from "../journal/pi-document.ts";
import { liveBatch, type Call } from "../journal/protocol.ts";
import { draftState } from "../journal/checklist-state.ts";
import { unreported } from "./pending-groups.ts";
import { durable, redact } from "../journal/review-errors.ts";

export function request(api: ToolExecutionApi) {
  return "tenet-child-" + api.taskId;
}
function expiryReason(sub: SubmissionRecord | undefined, deadline: boolean) {
  if (deadline) return "Delegation deadline reached";
  if (sub?.status === "unanswered") return redact(sub.reason);
  if (answerId(sub) === null) return "Worker stopped before answering";
  return "Worker returned without reporting this claim";
}
export const settle = Effect.fn("tenet.review.settle")(function* (
  job: ReviewJob,
  api: ToolExecutionApi,
  context: Context,
  signal?: number | "unsubmitted",
  deadline = false,
) {
  const child = yield* durable(() =>
    api.commit(async (tx) => {
      const record = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
      if (!record) return;
      const sub = await tx.submissionByRequest(record.id, request(api));
      const draft = await tx.doc(document);
      const doc = draftState(job, draft.state);
      const b = doc.batches.find((x) => x.task === api.taskId && x.conversation === record.id);
      if (!b || !matches(api, sub, signal, b.submission)) return;
      const answer = answerId(sub);
      const expired = answer === null || unreported(doc, b).length > 0;
      const cmd = host(doc.run, { kind: "settleBatch", batch: b.id, answer, expired }, api.now(), [
        "settle",
        api.taskId,
      ]);
      if (liveBatch(b)) await apply(tx, job, cmd);
      return expired ? [expiryReason(sub, deadline)] : [];
    }, context),
  );
  if (!child) return yield* problem("No matching child settlement");
  yield* bindState(api, context, job);
  return { structuredOutput: { errors: child } };
});
export const expire = Effect.fnUntraced(function* (c: Call) {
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
  return yield* settle(job, api, context, undefined, true);
});
export function notified(api: ToolExecutionApi, sub: SubmissionRecord) {
  return sub.type === "input" && sub.notify?.taskId === api.taskId && sub.notify.key === "settled";
}
function matches(
  api: ToolExecutionApi,
  sub: SubmissionRecord | undefined,
  signal: number | "unsubmitted" | undefined,
  saved: number | null,
) {
  if (signal === "unsubmitted") return !sub && saved === null;
  return (
    signal === undefined || (!!sub && signal === sub.id && saved === sub.id && notified(api, sub))
  );
}

function answerId(sub?: SubmissionRecord) {
  return sub?.type === "input" && sub.status === "done" ? sub.answer : null;
}
