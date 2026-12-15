import { type Cause, type Context, Effect, Exit, Queue, Schema, Stream } from "effect";
import { modelError, type ReviewError } from "./errors.ts";
import { MeterUsage, type Budget } from "./budget.ts";
import { type Assignments, response, traceCall } from "./tracing.ts";
import { lazyStream, type AssistantMessageEvent, type ModelCost } from "@earendil-works/pi-ai";
import type { Harness, UsageState } from "@earendil-works/pi-durable";
import type { StreamFn } from "./index.ts";

export function estimate(context: object, cost: ModelCost, output: number) {
  const rates = [cost, ...(cost.tiers ?? [])];
  const inputRate = Math.max(...rates.map((r) => Math.max(r.input, r.cacheWrite, r.cacheRead)));
  const outputRate = Math.max(...rates.map((r) => r.output));
  return {
    input: Math.ceil(Buffer.byteLength(JSON.stringify(context)) / 4),
    output,
    inputRate,
    outputRate,
  };
}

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
    if (next.done) return yield* modelError("Model stream ended without a response");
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
      const { usage, provider, model } = message;
      const known = event.type === "done" || usage.totalTokens || usage.cost.total;
      return { terminal, usage: known ? usage : undefined, bucket: `models/${provider}/${model}` };
    }
    yield* Queue.offer(events, event);
  }
});

function request(
  stream: StreamFn,
  budget: Budget,
  events: Events,
  [model, context, options]: Parameters<StreamFn>,
) {
  return Effect.gen(function* () {
    const output = Math.min(model.maxTokens, options?.maxTokens ?? 4096);
    const estimateInput = yield* Effect.try({
      try: () => estimate(context, model.cost, output),
      catch: modelError,
    });
    const bucket = `models/${model.provider}/${model.id}`;
    const result = yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const ticket = yield* budget.reserve(estimateInput, bucket);
        const source = () => stream(model, context, { ...options, maxTokens: ticket.maxTokens });
        return yield* restore(forward(source, ticket, events)).pipe(
          Effect.onExit((exit) =>
            Exit.isSuccess(exit)
              ? ticket.settle(exit.value.usage, exit.value.bucket)
              : ticket.settle(),
          ),
        );
      }),
    );
    if (budget.failure) return yield* budget.failure;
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
          request(stream, budget, events, args),
        );
        const fiber = Effect.runForkWith(services)(work, { signal: options?.signal });
        fiber.addObserver((exit) => {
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

const Receipt = Schema.Struct({
  bucket: Schema.NonEmptyString,
  usd: MeterUsage.fields.cost.fields.total,
});
type Receipt = typeof Receipt.Type;
const Usage = Schema.Record(Schema.String, MeterUsage);
const Totals = Schema.Struct({ models: Usage, tools: Usage });

// Pi aggregates usage by model. Capture the request identity while the entry still has it.
export function receipts(harness: Harness) {
  const committed = new Map<string, Receipt>();
  harness.observeCommits({
    advance({ changes }) {
      for (const change of changes) {
        if (change.type !== "entry") continue;
        for (const message of change.value.model ?? []) {
          if (message.role !== "assistant" || !("tenetRequestId" in message)) continue;
          const id = message.tenetRequestId;
          if (typeof id !== "string") continue;
          const bucket = `models/${message.provider}/${message.model}`;
          const usd = Math.max(committed.get(id)?.usd ?? 0, message.usage.cost.total);
          committed.set(id, { bucket, usd });
        }
      }
    },
    end() {},
  });
  return committed;
}

export const costUsd = Effect.fnUntraced(function* (
  settled: Readonly<Record<string, Receipt>>,
  committed: ReadonlyMap<string, Receipt>,
  raw: UsageState,
) {
  const usage = yield* Schema.decodeUnknownEffect(Totals)(raw);
  const requests = new Map(
    yield* Schema.decodeUnknownEffect(Schema.Array(Schema.Tuple([Schema.String, Receipt])))(
      Array.from(committed),
    ),
  );
  for (const [id, { bucket, usd }] of Object.entries(settled)) {
    requests.set(id, { bucket, usd: Math.max(usd, committed.get(id)?.usd ?? 0) });
  }
  const totals = new Map<string, number>();
  for (const { bucket, usd } of requests.values()) {
    totals.set(bucket, (totals.get(bucket) ?? 0) + usd);
  }
  // Classifier results, compaction and earlier sessions can lack a tagged assistant entry.
  for (const kind of ["models", "tools"] as const) {
    for (const [name, entry] of Object.entries(usage[kind])) {
      const bucket = kind + "/" + name;
      totals.set(bucket, Math.max(totals.get(bucket) ?? 0, entry.cost.total));
    }
  }
  let total = 0;
  for (const amount of totals.values()) total += amount;
  return yield* Schema.decodeUnknownEffect(Receipt.fields.usd)(Number(total.toPrecision(15)));
}, Effect.mapError(modelError));
