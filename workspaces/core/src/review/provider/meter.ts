import { type Cause, type Context, Effect, Exit, Queue, Schema, Stream } from "effect";
import { problem } from "../../check/index.ts";
import { policy } from "./compaction.ts";
import { modelError, durable } from "../journal/review-errors.ts";
import { ledger, MeterUsage, tokens, digest } from "./ledger.ts";
import { estimate, generationLimit } from "./estimate.ts";
import type { Budget } from "./budget.ts";
import { type Assignments, type Assignment, response, traceCall } from "../journal/tracing.ts";
import { lazyStream, type AssistantMessageEvent } from "@earendil-works/pi-ai";
import type { CheckError as ReviewError } from "../../check/index.ts";
import type { StreamFn } from "./review-options.ts";
import { ctx } from "../journal/harness.ts";
import {
  DEFAULT_STALL_TIMEOUT_MS,
  bindAttemptSignal,
  consumeWithStallTimeout,
  type TerminalEvent,
} from "./stall.ts";
type Events = Queue.Queue<AssistantMessageEvent, ReviewError | Cause.Done>;
type Ticket = Effect.Success<ReturnType<Budget["reserve"]>>;

const settleEvent = Effect.fnUntraced(function* ({
  event,
  ticket,
}: {
  event: TerminalEvent;
  ticket: Ticket;
}) {
  const message = event.type === "done" ? event.message : event.error;
  yield* Schema.decodeUnknownEffect(MeterUsage)(message.usage).pipe(Effect.mapError(modelError));
  yield* response(message);
  const tagged = { ...message, tenetRequestId: ticket.id };
  const terminal =
    event.type === "done" ? { ...event, message: tagged } : { ...event, error: tagged };
  const { usage } = message;
  const known = tokens(usage) > 0 || usage.cost.total > 0;
  return {
    terminal,
    usage: known ? usage : undefined,
    output: yield* Effect.try({ try: () => digest(message), catch: modelError }),
    turn: event.type === "done",
    content: message.content,
  };
});

function available(role: Assignment["role"], model: Parameters<StreamFn>[0], output: number) {
  const small = role === "ask" || role === "rubric";
  const settings = small ? undefined : policy(role, model);
  return small
    ? model.contextWindow - output
    : model.contextWindow - (settings?.reserveTokens ?? model.contextWindow);
}
const admission = Effect.fnUntraced(function* (
  model: Parameters<StreamFn>[0],
  context: Parameters<StreamFn>[1],
  limit: number | undefined,
  bucket: string,
  assignment: Assignment,
  budget: Budget,
) {
  const { role } = assignment;
  const output = Math.min(model.maxTokens, generationLimit[role], limit ?? model.maxTokens);
  const input = yield* Effect.try({
    try: () => estimate(context, model.cost, output, bucket),
    catch: modelError,
  });
  const target = available(role, model, output);
  const required = role === "rubric" ? input.input : input.measured + input.trailing;
  if (required > target || target <= 0) {
    budget.diagnostics.deny(assignment, {
      dimension: "context",
      estimatedInput: required,
      requestedOutput: output,
    });
    const overflow = required + output > model.contextWindow;
    const issue = overflow
      ? problem("Request exceeds the model context window", "provider")
      : problem("Request exceeds the available review context", "budget");
    if (role === "coordinator" || role === "ask") budget.failure = issue;
    return yield* issue;
  }
  return input;
});

// Pi can resume an interrupted generation. A one-turn judge must never buy that turn twice.
const firstAttempt = Effect.fnUntraced(function* (budget: Budget, session?: string) {
  const book = yield* durable(() => budget.h.snapshot(ledger, ctx));
  if (!session || Object.values(book?.requests ?? {}).some((r) => r.session === session))
    return yield* modelError();
});

function runAttempt({
  stream,
  budget,
  events,
  args,
  ticket,
  stallTimeoutMs,
}: {
  stream: StreamFn;
  budget: Budget;
  events: Events;
  args: Parameters<StreamFn>;
  ticket: Ticket;
  stallTimeoutMs: number;
}) {
  const [model, context, options] = args;
  const attempt = bindAttemptSignal(options?.signal);
  const source = () =>
    stream(model, context, {
      ...options,
      signal: attempt.controller.signal,
      maxTokens: ticket.maxTokens,
    });
  const work = consumeWithStallTimeout({
    source,
    model,
    events,
    attempt: attempt.controller,
    parentSignal: options?.signal,
    stallTimeoutMs,
    deadlineMs: budget.deadline,
  }).pipe(Effect.flatMap((event) => settleEvent({ event, ticket })));
  return { attempt, work };
}

type RequestInput = {
  stream: StreamFn;
  budget: Budget;
  events: Events;
  args: Parameters<StreamFn>;
  assignment: Assignment;
  stallTimeoutMs: number;
};

const request = Effect.fnUntraced(function* (input: RequestInput) {
  const { budget, events, args, assignment } = input;
  const [model, context, options] = args;
  const { role, verification = false } = assignment;
  if (role === "rubric") yield* firstAttempt(budget, options?.sessionId);
  const bucket = `models/${model.provider}/${model.id}`;
  const estimateInput = yield* admission(
    model,
    context,
    options?.maxTokens,
    bucket,
    assignment,
    budget,
  );
  const result = yield* Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const ticket = yield* budget.reserve(estimateInput, {
        bucket,
        session: options?.sessionId ?? "",
        role,
        verification,
        request: yield* Effect.try({ try: () => digest(context), catch: modelError }),
      });
      const { attempt, work } = runAttempt({ ...input, ticket });
      return yield* restore(work).pipe(
        Effect.onExit((exit) => {
          if (!Exit.isSuccess(exit)) attempt.controller.abort(options?.signal?.reason);
          attempt.release();
          return Exit.isSuccess(exit)
            ? ticket.settle(
                exit.value.usage,
                exit.value.output,
                exit.value.turn,
                exit.value.content,
              )
            : ticket.settle();
        }),
      );
    }),
  );
  if (budget.failure?.code === "journal") return yield* budget.failure;
  yield* Queue.offer(events, result.terminal);
});

export function metered({
  stream,
  budget,
  assignments,
  services,
  stallTimeoutMs = DEFAULT_STALL_TIMEOUT_MS,
}: {
  stream: StreamFn;
  budget: Budget;
  assignments: Assignments;
  services: Context.Context<never>;
  stallTimeoutMs?: number;
}): StreamFn {
  return (...args) => {
    const [model, , options] = args;
    return lazyStream(
      model,
      async () => {
        const events = await Effect.runPromise(
          Queue.make<AssistantMessageEvent, ReviewError | Cause.Done>(),
        );
        const assignment = assignments.lookup(options?.sessionId);
        const name = model.provider + "/" + model.id;
        const work = traceCall(
          assignment,
          name,
          options?.reasoning ?? "off",
          request({ stream, budget, events, args, assignment, stallTimeoutMs }),
        );
        const fiber = Effect.runForkWith(services)(work, { signal: options?.signal });
        budget.pending.add(fiber);
        fiber.addObserver((exit) => {
          budget.pending.delete(fiber);
          if (Exit.isSuccess(exit)) Queue.endUnsafe(events);
          else Queue.failCauseUnsafe(events, exit.cause);
        });
        return Stream.toAsyncIterable(Stream.fromQueue(events));
      },
      undefined,
      options?.signal,
    );
  };
}
