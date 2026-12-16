import { type Cause, type Context, Effect, Exit, Queue, Schema, Stream } from "effect";
import { problem } from "../check/index.ts";
import { policy } from "./compaction.ts";
import { modelError } from "./errors.ts";
import { MeterUsage, tokens, digest } from "./ledger.ts";
import { estimate, generationLimit } from "./estimate.ts";
import { type Budget } from "./budget.ts";
import { type Assignments, type Role, response, traceCall } from "./tracing.ts";
import { lazyStream, type AssistantMessageEvent } from "@earendil-works/pi-ai";
import type { CheckError as ReviewError } from "../check/index.ts";
import type { StreamFn } from "./provider.ts";

type Events = Queue.Queue<AssistantMessageEvent, ReviewError | Cause.Done>;
type Ticket = Effect.Success<ReturnType<Budget["reserve"]>>;
const forward = Effect.fnUntraced(function* (
  source: () => AsyncIterable<AssistantMessageEvent>,
  ticket: Ticket,
  events: Events,
) {
  const iterator = yield* Effect.try({
    try: () => source()[Symbol.asyncIterator](),
    catch: modelError,
  });
  for (;;) {
    const next = yield* Effect.tryPromise({ try: () => iterator.next(), catch: modelError });
    if (next.done) return yield* modelError();
    const event = next.value;
    if (event.type === "done" || event.type === "error") {
      const message = event.type === "done" ? event.message : event.error;
      yield* Schema.decodeUnknownEffect(MeterUsage)(message.usage).pipe(
        Effect.mapError(modelError),
      );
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
      };
    }
    yield* Queue.offer(events, event);
  }
});

const admission = Effect.fnUntraced(function* (
  model: Parameters<StreamFn>[0],
  context: Parameters<StreamFn>[1],
  limit: number | undefined,
  bucket: string,
  role: Role | "ask",
  budget: Budget,
) {
  const output = Math.min(model.maxTokens, generationLimit, limit ?? generationLimit);
  const input = yield* Effect.try({
    try: () => estimate(context, model.cost, output, bucket),
    catch: modelError,
  });
  const settings = role === "ask" ? undefined : policy(role, model);
  const target =
    role === "ask"
      ? model.contextWindow - output
      : model.contextWindow - (settings?.reserveTokens ?? model.contextWindow);
  if (input.measured + input.trailing > target || target <= 0) {
    const issue = problem("Request exceeds the available review context", "budget");
    if (role === "coordinator" || role === "ask") budget.failure = issue;
    return yield* issue;
  }
  return input;
});

function request(
  stream: StreamFn,
  budget: Budget,
  events: Events,
  [model, context, options]: Parameters<StreamFn>,
  role: Role | "ask",
) {
  return Effect.gen(function* () {
    const bucket = `models/${model.provider}/${model.id}`;
    const estimateInput = yield* admission(
      model,
      context,
      options?.maxTokens,
      bucket,
      role,
      budget,
    );
    const result = yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const ticket = yield* budget.reserve(estimateInput, {
          bucket,
          session: options?.sessionId ?? "",
          role,
          request: yield* Effect.try({ try: () => digest(context), catch: modelError }),
        });
        const source = () => stream(model, context, { ...options, maxTokens: ticket.maxTokens });
        return yield* restore(forward(source, ticket, events)).pipe(
          Effect.onExit((exit) =>
            Exit.isSuccess(exit)
              ? ticket.settle(exit.value.usage, exit.value.output, exit.value.turn)
              : ticket.settle(),
          ),
        );
      }),
    );
    if (budget.failure?.code === "journal") return yield* budget.failure;
    yield* Queue.offer(events, result.terminal);
  });
}

export function metered(
  stream: StreamFn,
  budget: Budget,
  assignments: Assignments,
  services: Context.Context<never>,
): StreamFn {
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
          request(stream, budget, events, args, assignment.role),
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
