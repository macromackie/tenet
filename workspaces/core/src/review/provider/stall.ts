import { type Cause, Effect, Option, Queue } from "effect";
import type { Api, AssistantMessage, AssistantMessageEvent, Model } from "@earendil-works/pi-ai";
import { problem, type CheckError } from "../../check/index.ts";
import { modelError } from "../journal/review-errors.ts";

export const DEFAULT_STALL_TIMEOUT_MS = 25_000;

export type TerminalEvent = Extract<AssistantMessageEvent, { type: "done" | "error" }>;
type Events = Queue.Queue<AssistantMessageEvent, CheckError | Cause.Done>;

const emptyUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export function resolveStallTimeoutMs(value?: number) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : DEFAULT_STALL_TIMEOUT_MS;
}

export function nextWaitMs({
  stallTimeoutMs,
  deadlineMs,
  nowMs = Date.now(),
}: {
  stallTimeoutMs: number;
  deadlineMs: number;
  nowMs?: number;
}) {
  const remainingMs = deadlineMs - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.min(stallTimeoutMs, remainingMs);
}

export function bindAttemptSignal(parent?: AbortSignal) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason);
    else parent.addEventListener("abort", onAbort, { once: true });
  }
  const release = () => {
    parent?.removeEventListener("abort", onAbort);
  };
  return { controller, release };
}

function eventResponseId(event: AssistantMessageEvent) {
  if ("partial" in event && event.partial.responseId) return event.partial.responseId;
  return undefined;
}

function closeIterator(iterator: AsyncIterator<AssistantMessageEvent>) {
  const finish = iterator.return?.();
  if (finish) void finish.catch(() => undefined);
}

export function stallErrorEvent({
  model,
  stallTimeoutMs,
  responseId,
  timestamp = Date.now(),
}: {
  model: Model<Api>;
  stallTimeoutMs: number;
  responseId?: string | undefined;
  timestamp?: number;
}): Extract<AssistantMessageEvent, { type: "error" }> {
  const errorMessage = `OpenRouter request timed out after ${stallTimeoutMs}ms without stream activity`;
  const error: AssistantMessage = {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { ...emptyUsage, cost: { ...emptyUsage.cost } },
    stopReason: "error",
    errorMessage,
    timestamp,
    ...(responseId ? { responseId } : {}),
  };
  return { type: "error", reason: "error", error };
}

type ReadInput = {
  iterator: AsyncIterator<AssistantMessageEvent>;
  model: Model<Api>;
  events: Events;
  attempt: AbortController;
  parentSignal?: AbortSignal | undefined;
  stallTimeoutMs: number;
  deadlineMs: number;
};

const onTimeout = Effect.fnUntraced(function* ({
  attempt,
  model,
  stallTimeoutMs,
  deadlineMs,
  responseId,
}: Pick<ReadInput, "attempt" | "model" | "stallTimeoutMs" | "deadlineMs"> & {
  responseId?: string | undefined;
}) {
  attempt.abort(new Error("OpenRouter stream stalled"));
  if (Date.now() >= deadlineMs) return yield* problem("Review deadline reached", "deadline");
  return stallErrorEvent({ model, stallTimeoutMs, responseId });
});

const readEvents = Effect.fnUntraced(function* (input: ReadInput) {
  const { iterator, events, parentSignal, stallTimeoutMs, deadlineMs } = input;
  let responseId: string | undefined;
  for (;;) {
    const waitMs = nextWaitMs({ stallTimeoutMs, deadlineMs });
    if (waitMs <= 0) return yield* problem("Review deadline reached", "deadline");
    const polled = yield* Effect.tryPromise({
      try: () => iterator.next(),
      catch: modelError,
    }).pipe(Effect.timeoutOption(waitMs));
    if (parentSignal?.aborted) return yield* Effect.interrupt;
    if (Option.isNone(polled)) return yield* onTimeout({ ...input, responseId });
    if (polled.value.done) return yield* modelError();
    const event = polled.value.value;
    if (event.type === "done" || event.type === "error") return event;
    responseId = eventResponseId(event) ?? responseId;
    yield* Queue.offer(events, event);
  }
});

export const consumeWithStallTimeout = Effect.fnUntraced(function* (
  input: Omit<ReadInput, "iterator"> & { source: () => AsyncIterable<AssistantMessageEvent> },
) {
  const iterator = yield* Effect.try({
    try: () => input.source()[Symbol.asyncIterator](),
    catch: modelError,
  });
  return yield* readEvents({ ...input, iterator }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        closeIterator(iterator);
      }),
    ),
  );
});
