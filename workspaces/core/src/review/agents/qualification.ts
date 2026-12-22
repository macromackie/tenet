import { withAbortSignal } from "@earendil-works/chord/context";
import { reviewCodemode, type CodemodeAdapter } from "../inspection/codemode.ts";

import { Effect, Exit } from "effect";
import {
  createModels,
  fauxAssistantMessage,
  fauxToolCall,
  fauxProvider,
} from "@earendil-works/pi-ai";
import { createRegistry } from "@earendil-works/pi-durable";
import { durable } from "../journal/review-errors.ts";
import { problem } from "../../check/index.ts";
import { ctx, scopedHarness } from "../journal/harness.ts";
import { reviewTelemetry } from "../provider/telemetry.ts";

const script = `
if (typeof models !== "undefined" || typeof process !== "undefined" ||
    typeof fetch !== "undefined" || "probe" in tools ||
    "codemode" in tools) return null;
const result = await tools.frozen_read({claim:"C1",side:"head",path:"fixture.ts"});
const item = result.items.find(item => item.text.startsWith("select:"));
return {key:result.key,id:item.id,start:7,end:item.text.length};
`;

const probe = Effect.fnUntraced(function* () {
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
    return Effect.succeed({ call: api.callId, role: "worker", deadlineMs: api.now() + 5000 });
  },
  consult({ call, query, parent }) {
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
  deliver({ call, selection: selected }) {
    if (call !== "offline" || selected.id !== "b" || selected.text !== "embedded")
      return Effect.fail(problem("Unexpected selection"));
    return Effect.succeed({ output: [{ type: "text", text: "host:" + selected.text }] });
  },
};

// The private harness has its own scope and drains before the caller's check starts.
export const qualifyRuntime = Effect.fnUntraced(function* () {
  if (!Bun.embeddedFiles.length || process.env.TENET_RELEASE_PROBE !== "1") return;
  const result = yield* Effect.exit(Effect.scoped(probe()));
  if (Exit.isSuccess(result))
    process.stderr.write("tenet.runtime " + JSON.stringify(result.value) + "\n");
  else return yield* problem("Embedded review qualification failed");
});
