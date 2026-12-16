import { withAbortSignal } from "@earendil-works/chord/context";
import type { CodemodeAdapter } from "./codemode.ts";

import { Effect, Exit, Metric } from "effect";
import {
  createModels,
  fauxAssistantMessage,
  fauxToolCall,
  fauxProvider,
} from "@earendil-works/pi-ai";
import {
  createRegistry,
  ProviderDoc,
  type Tx,
  type ConversationId,
} from "@earendil-works/pi-durable";
import { durable } from "./errors.ts";
import { problem } from "../check/index.ts";
import { ctx, scopedHarness } from "./harness.ts";
export type Role = "coordinator" | "reviewer" | "challenger";

export type Assignment = { role: Role | "ask" | "rubric"; id: string };
export class Assignments {
  private readonly sessions = new Map<string, Assignment>();
  constructor(readonly fallback: Assignment) {}
  bind(tx: Tx, conversation: ConversationId, assignment: Assignment) {
    return Effect.map(
      durable(() => tx.doc(ProviderDoc, conversation)),
      (doc) => {
        this.sessions.set(doc.sessionId, assignment);
      },
    );
  }
  lookup(session?: string) {
    return this.sessions.get(session ?? "") ?? this.fallback;
  }
}

function attributes({ role, id }: Assignment, model: string, effort: string) {
  return Effect.annotateCurrentSpan({ model, effort, role, "obligation.id": id, cost_usd: 0 });
}

const spend = Metric.counter("tenet.review.cost_usd");
export const response = Effect.fnUntraced(function* (message: {
  responseId?: string;
  usage?: { cost: { total: number } };
}) {
  const cost = message.usage?.cost.total ?? 0;
  yield* Effect.annotateCurrentSpan("cost_usd", cost);
  if (message.responseId)
    yield* Effect.annotateCurrentSpan({
      responseId: message.responseId,
      generation_id: message.responseId,
    });
  yield* Metric.update(spend, cost);
});

const spans = {
  rubric: Effect.fn("tenet.review.rubric"),
  coordinator: Effect.fn("tenet.review.coordinator"),
  reviewer: Effect.fn("tenet.review.review"),
  challenger: Effect.fn("tenet.review.challenge"),
  ask: Effect.fn("tenet.review.ask"),
};
export function traceCall<A, E>(
  assignment: Assignment,
  model: string,
  effort: string,
  call: Effect.Effect<A, E>,
) {
  return spans[assignment.role](function* () {
    yield* attributes(assignment, model, effort);
    return yield* call;
  })();
}

const script = `
if (typeof models !== "undefined" || typeof process !== "undefined" ||
    typeof fetch !== "undefined" || "probe" in tools ||
    "codemode" in tools) return null;
const result = await tools.frozen_read({claim:"C1",side:"head",path:"fixture.ts"});
const item = result.items.find(item => item.text.startsWith("select:"));
return {key:result.key,id:item.id,start:7,end:item.text.length};
`;

const probe = Effect.fnUntraced(function* () {
  const { reviewTelemetry } = yield* Effect.promise(() => import("./telemetry.ts"));
  const { reviewCodemode } = yield* Effect.promise(() => import("./codemode.ts"));
  const run = yield* reviewTelemetry();
  const pi = fauxProvider();
  const models = createModels();
  models.setProvider(pi.provider);
  const registry = createRegistry();
  let delivered = "";
  const { extension, tools, modelTools } = yield* reviewCodemode(probeHost);
  registry.install(extension);
  pi.setResponses([
    fauxAssistantMessage(fauxToolCall("codemode", { code: script }, { id: "offline" }), {
      stopReason: "toolUse",
    }),
    ({ messages }) => {
      const result = messages.at(-1);
      if (result?.role === "toolResult" && !result.isError && result.content[0]?.type === "text")
        delivered = result.content[0].text;
      return fauxAssistantMessage("done");
    },
  ]);
  const model = { provider: pi.provider.id, modelId: pi.models[0].id };
  const agent = { model, extensions: [extension], tools, modelTools, cwd: null, maxTurns: 2 };
  yield* scopedHarness(null, { models, registry, telemetry: run.telemetry }, (h) =>
    durable(async (signal) => {
      const root = await h.root(ctx, { agent });
      const input = await root.submit(
        { type: "input", content: "offline", requestId: "offline" },
        ctx,
      );
      await input.wait(withAbortSignal(signal, ctx));
      await h.waitForIdle(ctx);
    }),
  );
  return {
    delivered,
    active: run.active(),
    diagnostics: run.diagnostics(),
    scripted: pi.state.callCount,
  };
});

const probeHost: CodemodeAdapter<string> = {
  authorize(api) {
    return Effect.succeed({ call: api.callId, role: "reviewer", deadlineMs: api.now() + 5000 });
  },
  consult(call, query, parent) {
    if (
      query.kind !== "file" ||
      query.path !== "fixture.ts" ||
      parent.callId !== "offline" ||
      call !== "offline/c1"
    )
      return Effect.fail(problem("Unexpected offline call"));
    return Effect.succeed({
      complete: true,
      items: [
        { id: "a", text: "skip" },
        { id: "b", text: "select:embedded" },
      ],
    });
  },
  deliver(call, selected) {
    if (call !== "offline" || selected.id !== "b" || selected.text !== "embedded")
      return Effect.fail(problem("Unexpected selection"));
    return Effect.succeed({ output: [{ type: "text", text: "host:" + selected.text }] });
  },
};

// Qualification exercises a private in-memory harness. The caller’s check still runs normally.
if (
  Bun.embeddedFiles.length &&
  process.argv[2] === "check" &&
  process.env.TENET_RELEASE_PROBE === "1"
) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once("SIGINT", abort);
  const result = await Effect.runPromiseExit(Effect.scoped(probe()), { signal: controller.signal });
  process.off("SIGINT", abort);
  if (Exit.isSuccess(result))
    process.stderr.write("tenet.runtime " + JSON.stringify(result.value) + "\n");
}
