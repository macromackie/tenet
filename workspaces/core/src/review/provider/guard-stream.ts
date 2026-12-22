import { Effect } from "effect";
import { type createModels, lazyStream, type AssistantMessageEvent } from "@earendil-works/pi-ai";
import { defineDoc } from "@earendil-works/pi-durable";
import { ctx } from "../journal/harness.ts";
import { problem, type RubricReason } from "../../check/index.ts";
import type { StreamFn } from "./review-options.ts";
import { durable } from "../journal/review-errors.ts";
import { metered } from "./meter.ts";
import type { Budget } from "./budget.ts";
import type { Assignments } from "../journal/tracing.ts";

export type Catalog = { models: ReturnType<typeof createModels>; assignments: Assignments };
export const restoreAccess = Effect.fnUntraced(function* (
  models: Catalog["models"],
  budget: Budget,
) {
  const prior = yield* durable(() => budget.h.snapshot(denied, ctx));
  const gate = access(models);
  gate.blocked = prior?.reason ?? null;
});
type Denial = "authentication" | "authorization";
const denied = defineDoc<{ reason: Denial | null }>({
  kind: "tenet.openrouter-denial",
  scope: "session",
  version: 1,
  initial: () => ({ reason: null }),
  checkpointWhen: () => true,
});
type Gate = { onLength?: () => void; blocked: Denial | null; errors: Map<string, RubricReason> };
const gates = new WeakMap<Catalog["models"], Gate>();
export function access(models: Catalog["models"]): Gate {
  return gates.getOrInsertComputed(models, () => ({ blocked: null, errors: new Map() }));
}

function statusOf(message: string) {
  const status =
    /(?:^|\berror:\s*|\bHTTP(?:\/\d(?:\.\d)?)?\s+|\bstatus(?: code)?[\s:=]+|["'](?:status|code)["']\s*:\s*)(\d{3})\b/iu.exec(
      message.trim(),
    )?.[1];
  return status;
}
export function providerReason(message: string): RubricReason {
  const status = statusOf(message);
  if (status === "401") return "authentication";
  if (status === "403") return "authorization";
  if (status === "402" || /budget exhausted/iu.test(message)) return "budget";
  if (/unsupported .*effort|reasoning.*not supported/iu.test(message)) return "unsupported-effort";
  if (/unknown .*model|model[_ ]not[_ ]found|no such model/iu.test(message)) return "missing-model";
  if (/no provider access/iu.test(message)) return "no-provider";
  if (status === "404" || /no endpoints/iu.test(message)) return "unavailable-endpoint";
  return "network";
}
function streamFailure(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    (error.status === 401 || error.status === 403)
  )
    return problem("HTTP " + error.status, "provider");
  return error;
}
function openStream(stream: StreamFn, args: Parameters<StreamFn>) {
  const [model, context, options] = args;
  const open = Effect.try({
    try: () => {
      if (model.provider !== "openrouter" || !model.id.startsWith("openai/"))
        return stream(model, context, { ...options, cacheRetention: "short" });
      const compat = { ...model.compat, promptCacheKeyMode: "enabled" as const };
      return stream({ ...model, compat }, context, options);
    },
    catch: streamFailure,
  });
  return lazyStream(args[0], () => Effect.runPromise(open), undefined, args[2]?.signal);
}

async function block(gate: Gate, budget: Budget, reason: Denial) {
  if (gate.blocked) return;
  gate.blocked = reason;
  await budget.h.commit(async (tx) => {
    (await tx.doc(denied)).reason = reason;
  }, ctx);
}
function observeLength(gate: Gate, event: AssistantMessageEvent) {
  if (event.type === "done" && event.message.stopReason === "length") gate.onLength?.();
}

function monitored(stream: StreamFn, catalog: Catalog, budget: Budget): StreamFn {
  const { models, assignments } = catalog;
  const gate = access(models);
  async function* events(...args: Parameters<StreamFn>): AsyncGenerator<AssistantMessageEvent> {
    const [model, , opts] = args;
    const provider = model.provider;
    const assignment = assignments.lookup(opts?.sessionId);
    if (gate.blocked) return;
    const source = openStream(stream, args);
    for await (const event of source) {
      if (event.type !== "error") {
        observeLength(gate, event);
        yield event;
        continue;
      }
      const reason = providerReason(event.error.errorMessage ?? "");
      if (assignment.role === "rubric") gate.errors.set(assignment.id, reason);
      if (reason !== "authentication" && reason !== "authorization") {
        yield event;
        return;
      }
      await block(gate, budget, reason);
      const errorMessage = "Provider " + reason + " failed";
      budget.failure ??= problem(errorMessage, "provider");
      const { role, api, usage, stopReason, timestamp } = event.error;
      yield {
        ...event,
        error: {
          role,
          api,
          usage,
          stopReason,
          timestamp,
          provider,
          model: model.id,
          content: [],
          errorMessage,
        },
      };
      return;
    }
  }
  return (...args) => lazyStream(args[0], async () => events(...args), undefined, args[2]?.signal);
}
export function guarded({
  stream,
  catalog,
  budget,
  services,
  stallTimeoutMs,
}: {
  stream: StreamFn;
  catalog: Catalog;
  budget: Budget;
  services: Parameters<typeof metered>[0]["services"];
  stallTimeoutMs: number;
}): StreamFn {
  const gate = access(catalog.models);
  const measured = metered({
    stream: monitored(stream, catalog, budget),
    budget,
    assignments: catalog.assignments,
    services,
    stallTimeoutMs,
  });
  return (...args) =>
    lazyStream(
      args[0],
      async () => {
        const reason = gate.blocked;
        if (reason) return Effect.runPromise(problem("Provider " + reason + " failed", "provider"));
        return measured(...args);
      },
      undefined,
      args[2]?.signal,
    );
}
