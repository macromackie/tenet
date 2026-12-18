import { Effect, Layer } from "effect";
import { directory } from "../fixture.ts";
import {
  fauxToolCall as call,
  fauxAssistantMessage,
  fauxProvider,
  type FauxResponseFactory,
  type TranscriptContext,
  type ToolCall,
} from "@earendil-works/pi-ai";
import {
  reviewLayer,
  reviewProviderLayer,
  scanArchive,
  type ReviewOptions,
  type StreamFn,
} from "../../src/review/index.ts";
import { driver, Progress, type ChecklistDoc } from "../../src/check/index.ts";
import { storageLayer } from "../../src/storage/index.ts";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { defaults, ProbeLive } from "../../src/tools/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";

export const source = "export const send=1";
export function fixture(extra = "") {
  const repo = directory();
  repo.write(
    ".contracts/mail/CONTRACT.md",
    '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---\n## Delivery {#send}\nOnly send once.' +
      extra,
  );
  repo.write("mail.ts", source);
  return repo;
}
const choice: ReviewOptions["coordinator"] = {
  provider: "openrouter",
  modelId: "test",
  effort: "off",
};
export const options: ReviewOptions = {
  coordinator: choice,
  standard: choice,
  challenger: choice,
  fast: choice,
  trust: fingerprint("test"),
  limits: {
    maxWallMs: 15000,
    maxCalls: 128,
    maxSpawns: 32,
    maxTokens: 1000000,
    maxUsd: 5,
    maxConcurrency: 4,
  },
};
export function reviewServices(
  root: string,
  stream: StreamFn,
  settings = options,
  sandbox = SandboxLive,
) {
  return Layer.mergeAll(
    ProbeLive.pipe(Layer.provide(sandbox)),
    storageLayer(root, scanArchive),
    reviewLayer(settings).pipe(Layer.provide(reviewProviderLayer({ stream }))),
  );
}
export function check(
  root: string,
  stream: StreamFn = script(direct).stream,
  settings = options,
  events: ChecklistDoc[] = [],
  fresh = false,
  scope: "all" | "changed" = "all",
  sandbox = SandboxLive,
) {
  const env = Layer.merge(
    reviewServices(root, stream, settings, sandbox),
    Layer.succeed(Progress, {
      emit: (doc) =>
        Effect.sync(() => {
          events.push(doc);
        }),
    }),
  );
  return Effect.runPromise(
    driver({ root, scope, base: null, fresh, limits: defaults }).pipe(Effect.provide(env)),
  );
}
export function script(step: FauxResponseFactory) {
  const f = fauxProvider({
    provider: "openrouter",
    api: "faux",
    models: [{ id: "test", reasoning: true }],
  });
  f.setResponses(Array.from({ length: 50 }, () => step));
  return { stream: f.provider.streamSimple.bind(f.provider), state: f.state };
}
export function results(ctx: TranscriptContext) {
  return ctx.messages.flatMap((m) =>
    m.role === "toolResult" ? m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])) : [],
  );
}
export function parsedResults(ctx: TranscriptContext) {
  return results(ctx).map((text) => JSON.parse(text));
}
export function reply(...calls: ToolCall[]) {
  return fauxAssistantMessage(calls, { stopReason: "toolUse" });
}
export function pass(claim: string, refs: string[]) {
  return {
    claim,
    outcome: "pass",
    refs,
    receipts: [],
    reason: "Single send",
    counterexample: "No retry path",
    defects: [],
  };
}
export function direct(ctx: TranscriptContext) {
  const outputs = parsedResults(ctx);
  const [list, policy, file] = outputs;
  if (!list) return reply(call("checklist", {}));
  const claim = list.items[0].id;
  if (!policy) return reply(call("read", { kind: "policy", claim }));
  if (!file) return reply(call("read", { kind: "file", claim, path: "mail.ts" }));
  return reply(
    call("finish", { accept: [], decide: [pass(claim, [...policy.refs, ...file.refs])] }),
  );
}
