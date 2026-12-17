import { Effect } from "effect";
import { withAbortSignal } from "@earendil-works/chord/context";
import { ROOT_CONVERSATION_ID, type Harness, type Conversation } from "@earendil-works/pi-durable";
import { problem, type ReviewJob } from "../check/index.ts";
import { ctx } from "./harness.ts";
import { durable, modelError, redact } from "./errors.ts";
import { document, snapshot } from "./document.ts";
import { prepare, type Catalog } from "./models.ts";
import type { Agents } from "./delegate.ts";
import type { ReviewOptions, ReviewProvider } from "./provider.ts";
import type { Budget } from "./budget.ts";

type Runtime = Catalog & {
  h: Harness;
  agent: Agents;
  budget: Budget;
  options: ReviewOptions;
  source: ReviewProvider;
};
const submit = Effect.fnUntraced(function* ({
  h,
  root,
  content,
}: {
  h: Harness;
  root: Conversation;
  content: string;
}) {
  const requestId = "tenet-root";
  const id = yield* durable(() =>
    h.commit(async (tx) => {
      const record = await tx.submissionByRequest(ROOT_CONVERSATION_ID, requestId);
      const draft = await tx.doc(document);
      if (draft.root !== null && draft.root !== record?.id) return null;
      const id = record?.id ?? (await root.admit(tx, { type: "input", requestId, content }));
      draft.root = id;
      return id;
    }, ctx),
  );
  if (id === null) return yield* problem("Root binding changed");
  const submission = yield* durable(() => h.submission(id, ctx));
  if (!submission) return yield* problem("Missing root submission");
  const settled = yield* durable((signal) => submission.wait(withAbortSignal(signal, ctx)));
  if (settled.status === "unanswered" && settled.reason === "turn_limit")
    return yield* problem("Coordinator turn limit reached", "turn_limit");
  if (settled.type !== "input" || settled.status !== "done") return yield* modelError();
  yield* durable(() =>
    h.commit(async (tx) => {
      (await tx.doc(document)).answer = settled.answer;
    }, ctx),
  );
});
export function execute({
  runtime: r,
  job,
  content,
}: {
  runtime: Runtime;
  job: ReviewJob;
  content: string;
}) {
  return Effect.gen(function* () {
    const { h, budget, assignments } = r;
    const doc = yield* snapshot(h);
    if (doc.phase !== "open") return;
    if (doc.identity !== job.lease.identity) return yield* problem("Changed review inputs");
    const stored = yield* durable(() =>
      h.commit(async (tx) => {
        const draft = await tx.doc(document);
        draft.packet ??= redact(content);
        return draft.packet;
      }, ctx),
    );
    if (stored !== redact(content)) return yield* problem("Changed opening packet");
    yield* prepare(r, r.options, r.source, budget);
    const root = yield* durable(() => h.root(ctx, { agent: r.agent("coordinator") }));
    yield* durable(() =>
      h.commit(
        (tx) =>
          Effect.runPromise(assignments.bind(tx, root.id, { role: "coordinator", id: "root" })),
        ctx,
      ),
    );
    yield* submit({ h, root, content: stored });
    if ((yield* snapshot(h)).phase === "open")
      return yield* problem("Coordinator abandoned review without finishing", "abandoned");
  }).pipe(
    Effect.mapError((e) => r.budget.failure ?? e),
    Effect.withSpan("tenet.review.execute"),
  );
}

export const stop = Effect.fn("tenet.review.stop")(function* ({
  h,
  budget,
}: {
  h: Harness;
  budget: Budget;
}) {
  budget.stopped = true;
  const status = yield* durable(() => h.inspect(ctx));
  if (status.submissions.length || status.tasks.length) {
    const root = yield* durable(() => h.conversation(ROOT_CONVERSATION_ID, ctx));
    if (root) yield* durable(() => root.abort(ctx, { background: true }));
    yield* durable(() => h.waitForIdle(ctx));
  }
  yield* budget.drain();
  if (budget.failure?.code === "journal") return yield* budget.failure;
  budget.counts = yield* budget.reconcile();
  const spend = yield* budget.spend(yield* durable(() => h.usage(ctx)));
  yield* Effect.annotateCurrentSpan({ cost_usd: spend.usd, tokens: spend.tokens });
  return spend;
});
