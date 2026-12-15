import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  AssistantEntry,
  ROOT_CONVERSATION_ID,
  type AgentChange,
  type Conversation,
  type Harness,
  type HarnessOptions,
} from "@earendil-works/pi-durable";
import { Effect } from "effect";
import * as E from "../evidence/index.ts";
import type { AskJob, AskResult, ReviewOptions } from "./index.ts";
import { Budget } from "./budget.ts";
import { prepareModels } from "./models.ts";
import { answerAgent } from "./prompt.ts";
import { reviewDoc } from "./state.ts";
import { durable, invalid, reviewError, type ReviewError } from "./errors.ts";
import { dispatch, withHarness } from "./harness.ts";
import { ReviewProviderService } from "./provider.ts";
import { Assignments } from "./tracing.ts";

type RecordAnswer = Effect.Success<ReturnType<typeof E.deterministicAnswer>>;

const verifiedSession = Effect.fnUntraced(function* (
  harness: Harness,
  record: E.ResolvedAskContext,
) {
  const doc = yield* durable(() => harness.snapshot(reviewDoc, context));
  if (doc?.run === undefined) return null;
  if (doc.run !== record.run || doc.snapshot !== record.runSnapshot)
    return yield* invalid("Saved review does not match the requested run and snapshot.");
  return doc;
});

const forkReview = Effect.fnUntraced(function* (
  harness: Harness,
  record: E.ResolvedAskContext,
  agent: AgentChange,
) {
  const doc = yield* verifiedSession(harness, record);
  if (!doc) return null;
  const completed = yield* durable(() =>
    harness.commit((tx) => tx.submissionByRequest(ROOT_CONVERSATION_ID, "tenet-root"), context),
  );
  if (completed?.type !== "input" || completed.status !== "done") return null;
  if (completed.id !== doc.root || completed.answer !== doc.answer)
    return yield* invalid("Saved review does not match the recorded answer.");
  // Waiting for idle would resume any unfinished work in the copy.
  const { tasks, submissions } = yield* durable(() => harness.inspect(context));
  if (tasks.length || submissions.length) return null;
  const original = yield* durable(() => harness.conversation(ROOT_CONVERSATION_ID, context));
  if (!original) return null;
  return yield* durable(() =>
    original.fork(completed.answer, { ownership: { kind: "ownerless" }, agent }, context),
  );
});

const followUp = Effect.fnUntraced(function* (fork: Conversation, record: RecordAnswer) {
  const content = JSON.stringify({ record: record.text, question: record.question });
  const submission = yield* durable(() => fork.submit({ type: "input", content }, context));
  const settled = yield* durable(() => submission.wait(context));
  if (settled.type !== "input" || settled.status !== "done") return null;
  const entry = yield* durable(() =>
    fork.commit((tx) => tx.entry(AssistantEntry, settled.answer), context),
  );
  const message = entry?.model?.[0];
  if (message?.role !== "assistant") return null;
  return message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
});

const modelAnswer = Effect.fnUntraced(function* (
  job: AskJob,
  record: RecordAnswer,
  directory: string,
  options: ReviewOptions,
  budget: Budget,
) {
  const { coordinator } = options;
  const tiers = { fast: coordinator, standard: coordinator, deep: coordinator };
  const id = job.context.row?.id ?? job.context.obligations.map((o) => o.id).join(",");
  const assignments = new Assignments({ role: "ask", id });
  const models = yield* prepareModels({ ...options, tiers, classify: false }, budget, assignments);
  if (!models) return null;
  const { registry, agent } = answerAgent(job.context, coordinator);
  const config: HarnessOptions = {
    models,
    registry,
    settings: {
      retry: { enabled: false },
      stream: { maxRetries: 0, deferred: false },
      afterFailedRun: "withdraw",
    },
  };
  // A fork shares the copied session's ledger. Give the answer its own deadline and spend.
  return yield* withHarness(config, undefined, (ledger) =>
    Effect.gen(function* () {
      yield* budget.open(ledger);
      return yield* withHarness(config, directory, (harness) =>
        dispatch(harness, forkReview(harness, job.context, agent), budget, true, (fork) =>
          followUp(fork, record),
        ),
      );
    }),
  );
});

export const ask = Effect.fn("tenet.review.answer")(function* (
  job: AskJob,
): Effect.fn.Return<AskResult, ReviewError | E.EvidenceError, ReviewProviderService> {
  const { context, question, options, sessionCopyDir } = job;
  const record = yield* E.deterministicAnswer(context, question);
  const offline = { report: record.report, text: record.text, usedModel: false, costUsd: 0 };
  if (sessionCopyDir === null || !options) return offline;
  const budget = yield* Budget.make(options.limits);
  const answer = yield* modelAnswer(job, record, sessionCopyDir, options, budget);
  if (!answer) return { ...offline, costUsd: budget.costUsd };
  const text = record.text + "\n\nAdvisory answer\n" + answer;
  const report = context.finding
    ? yield* E.buildAskReport({ context, question: record.question, answer: text })
    : null;
  return { report, text, usedModel: true, costUsd: budget.costUsd };
}, Effect.mapError(reviewError));
