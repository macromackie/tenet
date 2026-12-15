import { Effect } from "effect";
import {
  configure,
  SubmissionSettled,
  type AgentChange,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolPark,
  type Tx,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { reviewDoc, type Child, type ReviewState } from "./state.ts";
import { decode, durable, invalid, type ReviewError } from "./errors.ts";
import { Assignment, ChildResult, result, type Tier } from "./protocol.ts";

export type Agents = (role: Child["role"], tier: Tier) => AgentChange;
type Request = Pick<Child, "role" | "tier" | "id">;

const start = Effect.fnUntraced(function* (
  tx: Tx,
  api: ToolExecutionApi,
  state: ReviewState,
  input: Request,
  agent: AgentChange,
) {
  const existing = (yield* durable(() => tx.scanConversations({ ownerTaskId: api.taskId }, 1)))
    .items[0];
  if (existing) return existing.id;
  const doc = yield* durable(() => tx.doc(reviewDoc));
  if (!doc.requested.includes(input.id)) return yield* invalid("Outside active review");
  const status = yield* state.status(input.id);
  const ready =
    input.role === "reviewer" ? status === "open" || status === "reassess" : status === "proposed";
  if (!ready || doc.children.some((c) => c.id === input.id && !c.done))
    return yield* invalid("Assignment unavailable");
  if (!(yield* state.budget.spawn(tx))) return null;
  const child = yield* durable(() =>
    tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } }),
  );
  yield* durable(() => configure(tx, child.id, agent));
  doc.children.push({ ...input, task: api.taskId, conversation: child.id, done: false });
  return child.id;
});

const assignment = Effect.fnUntraced(function* ({ id, role }: Request, state: ReviewState) {
  const { investigation } = yield* state.get(id);
  const { item } = investigation;
  const proposal = investigation.assessments().review;
  if (role === "challenger" && proposal?.outcome === "proposed")
    return JSON.stringify({ item, evidence: proposal.citations });
  return JSON.stringify({ item });
});

const finish = Effect.fnUntraced(function* (
  api: ToolExecutionApi,
  context: Context,
  state: ReviewState,
  answer?: number,
) {
  const update = Effect.fnUntraced(function* (tx: Tx) {
    const doc = yield* durable(() => tx.doc(reviewDoc));
    const child = doc.children.find((c) => c.task === api.taskId);
    if (!child) return yield* invalid("Missing child");
    if (!child.done) yield* state.budget.releaseChild(tx);
    child.done = true;
    if (answer !== undefined) child.answer = answer;
    return child.id;
  });
  const id = yield* durable(() => api.commit((tx) => Effect.runPromise(update(tx)), context));
  return yield* result(ChildResult, { id, status: yield* state.status(id) });
});

export const spawn = Effect.fnUntraced(function* (
  raw: unknown,
  api: ToolExecutionApi,
  context: Context,
  state: ReviewState,
  agent: Agents,
): Effect.fn.Return<ToolExecutionResult | ToolPark, ReviewError> {
  const signal = yield* durable(() => api.readSignal(SubmissionSettled, "settled", context));
  if (signal?.kind === "value") return yield* finish(api, context, state, signal.value.answer);
  const { id, role, tier = "standard" } = yield* decode(Assignment, raw);
  const input = { id, role, tier: role === "challenger" ? "deep" : tier } satisfies Request;
  const config = agent(role, input.tier);
  const childId = yield* durable(() =>
    api.commit((tx) => Effect.runPromise(start(tx, api, state, input, config)), context),
  );
  if (childId === null) return { kind: "sleep", until: api.now() + 50 };
  const child = yield* durable(() => api.conversation(childId, context));
  if (!child) return yield* invalid("Missing owned conversation");
  yield* durable(() =>
    api.commit((tx) => Effect.runPromise(state.assignments.bind(tx, childId, input)), context),
  );
  const content = yield* assignment(input, state);
  const submission = yield* durable(() =>
    child.submit(
      {
        type: "input",
        requestId: "tenet-child-" + api.taskId,
        content,
        notify: { taskId: api.taskId, key: "settled" },
      },
      context,
    ),
  );
  yield* durable(() =>
    api.commit(async (tx) => {
      const doc = await tx.doc(reviewDoc);
      const record = doc.children.find((c) => c.task === api.taskId);
      if (record) record.submission = submission.id;
    }, context),
  );
  return { kind: "sleep", signals: [SubmissionSettled.key("settled")], checkpoint: { childId } };
});
