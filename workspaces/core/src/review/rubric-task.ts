import {
  AssistantEntry,
  ProviderDoc,
  configure,
  defineTask,
  ROOT_CONVERSATION_ID,
  SubmissionSettled,
  UserEntry,
  type AgentChange,
  type ConversationId,
  type ConversationHandle,
  type NextTaskState,
  type EntryRecord,
  type SubmissionId,
  type TaskId,
  type Tx,
} from "@earendil-works/pi-durable";
import { Effect, Option, Schema as S } from "effect";
import {
  Answer,
  RubricTask,
  RubricPacket,
  type RubricReason,
  type Judgment,
} from "../check/index.ts";
import { fingerprint, hashBytes } from "../snapshot/index.ts";
import { ledger } from "./ledger.ts";
import { document } from "./document.ts";
import { redact } from "./errors.ts";
import type { Assignments } from "./tracing.ts";
import { Binding } from "./archive-links.ts";
export const kind = "tenet.rubric";
export const Input = S.Struct({
  task: RubricTask,
  content: S.NonEmptyString,
});
type Input = typeof Input.Type;
type Waiting = { phase: "settle"; child: ConversationId; submission: SubmissionId };
type Phase = { phase: "start" } | Waiting;
type Judge = (tier: RubricTask["tier"]) => AgentChange;
const read = S.decodeUnknownOption(S.fromJsonString(Answer), { onExcessProperty: "error" });

const packet = S.decodeUnknownOption(S.fromJsonString(RubricPacket), { onExcessProperty: "error" });
const syntax = S.decodeUnknownOption(S.fromJsonString(S.Unknown));
function reject(rejection: RubricReason) {
  const answer: Answer = { kind: "gap", reason: "Invalid or unsupported rubric answer" };
  return { answer, rejection };
}
function answer(record: EntryRecord, input: Input) {
  const message = record.model?.[0];
  if (message?.role !== "assistant" || message.stopReason !== "stop")
    return reject("unsupported-answer");
  if (message.content.some((b) => b.type === "toolCall")) return reject("unsupported-answer");
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  if (text.length > 8192 || redact(text) !== text) return reject("unsupported-answer");
  const material = packet(input.content);
  if (Option.isNone(material)) return reject("missing-evidence");
  return parseAnswer(text, material.value);
}
export function parseAnswer(text: string, evidence: RubricPacket) {
  const parsed = read(text);
  if (Option.isNone(parsed))
    return reject(Option.isNone(syntax(text)) ? "invalid-json" : "unsupported-answer");
  const answer = parsed.value;
  // JSON decoding silently replaces repeated fields in the flat response.
  const tokens = text.replace(/"(?:[^"\\]|\\.)*"/gu, '""');
  if (tokens.split(":").length !== Object.keys(answer).length + 1) return reject("invalid-json");
  if (redact(answer.reason) !== answer.reason) return reject("unsupported-answer");
  if (answer.kind === "gap") return { answer };
  if (redact(answer.counterexample) !== answer.counterexample) return reject("unsupported-answer");
  if (!/:\s*[01]\s*[,}]/u.test(tokens)) return reject("unsupported-answer");
  if (!answer.refs.every((ref) => evidence.excerpts.some((e) => e.ref === ref)))
    return reject("unknown-reference");
  if (!RubricPacket.supports(evidence, answer)) return reject("unsupported-answer");
  return { answer };
}

function request(input: Input) {
  return "tenet-rubric-" + input.task.id;
}

function intact(input: Input) {
  if (!S.is(Input)(input)) return false;
  const { id, ...descriptor } = input.task;
  return (
    fingerprint(descriptor) === id &&
    hashBytes(new TextEncoder().encode(input.content)) === input.task.packet
  );
}

function failure() {
  return {
    status: "terminal",
    outcome: { status: "failed", error: { message: "Invalid rubric binding" } },
  } as const;
}

function complete(result: Judgment | null) {
  return { status: "terminal", outcome: { status: "completed", result } } as const;
}

async function childFor(tx: Tx, task: TaskId, agent: AgentChange) {
  const old = await tx.scanConversations({ ownerTaskId: task }, 2);
  if (old.items.length > 1) return;
  if (old.items[0]) return old.items[0].id;
  const child = await tx.createConversation({ ownership: { kind: "task", taskId: task } });
  await configure(tx, child.id, agent);
  return child.id;
}

async function bound(tx: Tx, id: TaskId, input: Input, state: Waiting) {
  const owner = await tx.conversation(state.child);
  if (owner?.owner?.taskId !== id) return;
  const stored = (await tx.doc(document)).calls[String(id)];
  if (!S.is(Binding)(stored) || stored.rubric !== input.task.id || stored.task !== id) return;
  if (stored.submission !== state.submission || stored.conversation !== state.child) return;
  return notified(tx, id, input, state);
}
async function notified(tx: Tx, id: TaskId, input: Input, state: Waiting) {
  const sub = await tx.submissionByRequest(state.child, request(input));
  if (sub?.type !== "input" || sub.id !== state.submission) return;
  return sub.notify?.taskId === id && sub.notify.key === "settled" ? sub : undefined;
}

function delivered(entry: EntryRecord | undefined, content: string, child: ConversationId) {
  if (entry?.conversationId !== child || !UserEntry.is(entry)) return false;
  const user = entry.model?.[0];
  if (user?.role !== "user") return false;
  if (typeof user.content === "string") return content === user.content;
  return S.is(S.Tuple([S.Struct({ type: S.Literal("text"), text: S.Literal(content) })]))(
    user.content,
  );
}

async function assigned(tx: Tx, child: ConversationId, entry: EntryRecord) {
  if (entry.conversationId !== child || !AssistantEntry.is(entry)) return false;
  const message = entry.model?.[0];
  if (!message || !("tenetRequestId" in message) || typeof message.tenetRequestId !== "string")
    return false;
  const request = (await tx.doc(ledger)).requests[message.tenetRequestId];
  const provider = await tx.doc(ProviderDoc, child);
  return request?.role === "rubric" && request.turn && request.session === provider.sessionId;
}

export async function settlement(tx: Tx, id: TaskId, input: Input, state: Waiting) {
  const sub = await bound(tx, id, input, state);
  if (!sub || !intact(input)) return failure();
  if (sub.status === "unanswered") return complete(null);
  if (sub.status !== "done") return failure();
  const user = await tx.entry(sub.entry);
  const record = await tx.entry(sub.answer);
  if (!delivered(user, input.content, state.child)) return failure();
  if (!record || !(await assigned(tx, state.child, record))) return failure();
  return complete({
    task: input.task.id,
    conversation: state.child,
    submission: sub.id,
    entry: record.id,
    ...answer(record, input),
  });
}

type Admission = {
  id: TaskId;
  input: Input;
  child: ConversationHandle;
  assignments: Assignments;
  deadline: number;
};
async function admit(
  tx: Tx,
  { id, input, child, assignments, deadline }: Admission,
): Promise<NextTaskState<Phase, Judgment | null>> {
  if ((await tx.conversation(child.id))?.owner?.taskId !== id) return failure();
  const draft = await tx.doc(document);
  const requestId = request(input);
  const existing = await tx.submissionByRequest(child.id, requestId);
  if (existing || draft.calls[String(id)]) return failure();
  await Effect.runPromise(assignments.bind(tx, child.id, { role: "rubric", id: input.task.id }));
  const submission = await child.admit(tx, {
    type: "input",
    content: input.content,
    requestId,
    notify: { taskId: id, key: "settled" },
  });
  draft.calls[String(id)] = {
    rubric: input.task.id,
    conversation: child.id,
    submission,
    task: id,
  };
  return {
    status: "sleeping",
    until: deadline,
    signals: [SubmissionSettled.key("settled")],
    checkpoint: { phase: "settle", child: child.id, submission },
  };
}
export function rubricTask(assignments: Assignments, judge: Judge, deadline: number) {
  return defineTask<Input, Phase, Judgment | null>({
    name: kind,
    version: 1,
    initial: () => ({ phase: "start" }),
    phases: {
      start: async (task, runtime, context) => {
        const { id, input } = task;
        if (!intact(input) || task.conversationId !== ROOT_CONVERSATION_ID)
          return runtime.commit(failure, context);
        if (Date.now() >= deadline) return runtime.commit(() => complete(null), context);
        let created: ConversationId | undefined;
        await runtime.commit(async (tx) => {
          created = await childFor(tx, id, judge(input.task.tier));
          return undefined;
        }, context);
        const child = created && (await runtime.conversation(created, context));
        if (!child) return runtime.commit(failure, context);
        await runtime.commit(
          (tx) => admit(tx, { id, input, child, assignments, deadline }),
          context,
        );
      },
      settle: async ({ id, input, state }, runtime, context) => {
        const signal = await runtime.readSignal(SubmissionSettled, "settled", context);
        if (signal?.kind === "expired") return runtime.commit(() => complete(null), context);
        if (signal?.kind !== "value" || signal.value.id !== state.checkpoint.submission)
          return runtime.commit(failure, context);
        return runtime.commit((tx) => settlement(tx, id, input, state.checkpoint), context);
      },
    },
    abort: (task, runtime, context) =>
      runtime.commit(
        () => ({ status: "terminal", outcome: { status: "aborted", reason: task.kind } }),
        context,
      ),
  });
}
