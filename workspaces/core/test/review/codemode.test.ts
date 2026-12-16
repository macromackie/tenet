import { expect, test, spyOn } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { parseCodemodeSource } from "@earendil-works/pi-codemode/source";
import { createRegistry, type ToolExecutionApi } from "@earendil-works/pi-durable";
import { Effect } from "effect";
import {
  reviewCodemode,
  type CodemodeAdapter,
  type FrozenSelection,
} from "../../src/review/codemode.ts";
import { reviewSandbox, source } from "../../src/review/sandbox.ts";
import { reviewTelemetry } from "../../src/review/telemetry.ts";
import { ctx, scopedHarness } from "../../src/review/harness.ts";
import { durable } from "../../src/review/errors.ts";

const read = 'const r = await tools.frozen_read({claim:"C1",side:"head",path:"a.ts"});';
const choose = "return {key:r.key,id:r.items[1].id,start:1,end:3}";
function host() {
  const selected: FrozenSelection[] = [];
  const calls: string[] = [];
  const result: string[] = [];
  const waiting = Promise.withResolvers<void>();
  let block = true;
  const adapter: CodemodeAdapter<ToolExecutionApi> = {
    authorize(api) {
      return Effect.succeed({ role: "reviewer", call: api, deadlineMs: api.now() + 5000 });
    },
    consult(api, input, parent) {
      expect(parent).toMatchObject({ callId: "outer" });
      expect(api.callId).toStartWith("outer/c");
      expect(api.taskId).not.toBe(parent.taskId);
      if (input.kind === "search" && block) {
        block = false;
        waiting.resolve();
        return Effect.never;
      }
      calls.push(input.kind);
      return Effect.succeed({
        complete: true,
        items: [
          { id: "skip", text: "filtered" },
          { id: "ok", text: "a🌐b" },
        ],
      });
    },
    deliver(api, selection) {
      expect(api.callId).toBe("outer");
      selected.push(selection);
      return Effect.succeed({ output: [{ type: "text", text: "host:" + selection.text }] });
    },
  };
  return { selected, calls, waiting, adapter, result };
}
function fixture(code: string) {
  const pi = fauxProvider({ tokensPerSecond: 1000000 });
  const models = createModels();
  models.setProvider(pi.provider);
  const state = host();
  const offered: string[] = [];
  const prompts: string[] = [];
  const errors: string[] = [];
  pi.setResponses([
    fauxAssistantMessage(fauxToolCall("codemode", { code }, { id: "outer" }), {
      stopReason: "toolUse",
    }),
    ({ messages }) => {
      const last = messages.at(-1);
      if (last?.role === "toolResult" && last.content[0]?.type === "text") {
        state.result.push(last.isError ? "gap" : last.content[0].text);
        if (last.isError) errors.push(last.content[0].text);
      }
      prompts.push(JSON.stringify(messages.filter((m) => m.role === "system")));
      for (const message of messages)
        if (message.role === "system")
          offered.push(...(message.toolsAdded ?? []).map((t) => t.name));
      return fauxAssistantMessage("done");
    },
  ]);
  return { pi, models, offered, prompts, errors, ...state };
}

async function run(
  f: ReturnType<typeof fixture>,
  path: string | null = null,
  stage: "first" | "resume" | "once" = "once",
) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { tools, extension, modelTools } = yield* reviewCodemode(f.adapter);
        const observer = yield* reviewTelemetry(stage === "resume");
        const registry = createRegistry();
        registry.install(extension);
        const model = { provider: f.pi.provider.id, modelId: f.pi.models[0].id };
        const agent = { extensions: [extension], tools, modelTools, cwd: null, model, maxTurns: 2 };
        yield* scopedHarness(
          path,
          { registry, models: f.models, telemetry: observer.telemetry },
          (h) =>
            durable(async () => {
              if (stage !== "resume") {
                const root = await h.root(ctx, { agent });
                await root.submit({ type: "input", content: "offline", requestId: "request" }, ctx);
              }
              if (stage === "first") await f.waiting.promise;
              else await h.waitForIdle(ctx);
            }),
        );
        expect(observer.active()).toBe(0);
        expect(observer.diagnostics().phaseCount).toBeGreaterThan(0);
      }),
    ),
  );
}
test("real Pi gives scripts only frozen capabilities and delivers one host-selected subspan", async () => {
  const f = fixture(`
    if (typeof models!=="undefined" || typeof process!=="undefined" || typeof fetch!=="undefined" ||
        Object.keys(tools).sort().join()!=="frozen_graph,frozen_read,frozen_search") return null;
    ${read}
    if(r.items[0].text!=="filtered") return null;
    ${choose}`);
  await run(f);
  expect(f.offered).toEqual(["codemode"]);
  expect(f.calls).toEqual(["file"]);
  expect(f.result).toEqual(["host:🌐"]);
  expect(f.selected).toMatchObject([{ key: "c1", id: "ok", text: "🌐" }]);
});
test("Pi inlines frozen signatures and returns discovery without delivering evidence", async () => {
  const f = fixture('return await api("frozen_read");');
  await run(f);
  expect(f.result[0]).toContain("tools.frozen_read(");
  expect(f.calls).toEqual([]);
  expect(f.selected).toEqual([]);
  for (const name of ["frozen_read", "frozen_search", "frozen_graph"])
    expect(f.prompts[0]).toContain(name + "(");
});

test("only a matching claim and candidate can select a host-verified span", async () => {
  const select = 'return {claim:"C1",items:[{id:r.items[1].id,start:1,end:3}]}';
  const f = fixture(read + select);
  await run(f);
  expect(f.result).toEqual(["host:🌐"]);
  for (const code of [select.replace("C1", "C2"), "return r", 'return await api("frozen_read")']) {
    const bad = fixture(read + code);
    await run(bad);
    expect(bad.selected).toEqual([]);
    expect(bad.errors[0]).toContain("{ claim, items: [{ id, start, end }] }");
  }
});

test("forgery, extra output, split scalars, recursive access and timeouts confer no refs", async () => {
  for (const script of [
    'return "E123"',
    'await api("frozen_read"); return "E123"',
    read + 'return {key:"c1",id:"forged",start:0,end:1}',
    read + 'return {key:"c2",id:"ok",start:1,end:3}',
    read + 'return {key:"c1",id:"ok",start:1,end:2}',
    read + 'text("E123");' + choose,
    read + 'store("x","private");' + choose,
    "await tools.codemode({});" + read + choose,
    'await tools.frozen_read({kind:"probe",claim:"C1",side:"head",path:"a.ts"});' + read + choose,
    '// @options: {"timeout_ms":20}\nwhile(true){}',
  ]) {
    const f = fixture(script);
    await run(f);
    expect(f.selected, script).toEqual([]);
    expect(f.result, script).toEqual(["gap"]);
  }
}, 20000);

test("admission clamps script limits and scope exit joins workers after abort and timeout", async () => {
  const args = await Effect.runPromise(
    source(
      { code: '// @options: {"timeout_ms":100000,"max_output_tokens":100000}\nreturn 1' },
      250,
    ),
  );
  expect(parseCodemodeSource(args.code).options).toEqual({ timeoutMs: 250, maxOutputTokens: 1024 });
  const start = { startedAt: 0, seed: 1, onCall() {} };
  const pool = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const pool = yield* reviewSandbox();
        const abort = new AbortController();
        const a = pool.start("while(true){}", { ...start, signal: abort.signal });
        const b = pool.start("while(true){}", { ...start, timeoutMs: 50 });
        for (let i = 2; i < 6; i++) pool.start("while(true){}", start);
        const denied = pool.start("return 1", start);
        expect(pool.active).toBe(6);
        abort.abort();
        expect(yield* Effect.promise(() => denied.result)).toMatchObject({
          ok: false,
          error: { kind: "sandbox" },
        });
        expect(yield* Effect.promise(() => a.result)).toMatchObject({
          ok: false,
          error: { kind: "aborted" },
        });
        expect(yield* Effect.promise(() => b.result)).toMatchObject({
          ok: false,
          error: { kind: "timeout" },
        });
        return pool;
      }),
    ),
  );
  expect(pool.active).toBe(0);
});

for (const changed of [false, true]) {
  test(
    "nested restart " + (changed ? "rejects a changed VM" : "replays only unsettled work"),
    async () => {
      const dir = mkdtempSync("/tmp/tenet-codemode-");
      const f = fixture(
        read + 'await tools.frozen_search({claim:"C1",side:"head",term:"mail"});' + choose,
      );
      const original = CodemodeSandbox.prototype.start;
      try {
        await run(f, dir, "first");
        if (changed)
          spyOn(CodemodeSandbox.prototype, "start").mockImplementation(function (
            this: CodemodeSandbox,
            code,
            options,
          ) {
            return original.call(this, code, {
              ...options,
              onStarted(value) {
                options.onStarted?.(value + "-changed");
              },
            });
          });
        await run(f, dir, "resume");
        expect(f.calls.filter((c) => c === "file")).toHaveLength(1);
        expect(f.result).toEqual([changed ? "gap" : "host:🌐"]);
        expect(f.selected).toHaveLength(changed ? 0 : 1);
      } finally {
        CodemodeSandbox.prototype.start = original;
        rmSync(dir, { recursive: true, force: true });
      }
    },
    15000,
  );
}

test("the VM cannot dispatch a 33rd call or consume over 256 KiB in aggregate", async () => {
  for (const bytes of [1, 140000]) {
    const received: number[] = [];
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const pool = yield* reviewSandbox();
          const run = pool.start(
            `
        for(let i=0;i<33;i++) await tools.frozen_read({});
        return {key:"c1",id:"ok",start:0,end:1};
      `,
            {
              startedAt: 0,
              seed: 1,
              tools: [{ name: "frozen_read" }],
              onCall({ id }) {
                received.push(id);
                run.deliver(id, id, id, { ok: true, value: "a".repeat(bytes) });
              },
            },
          );
          return yield* Effect.promise(() => run.result);
        }),
      ),
    );
    expect(result).toMatchObject({ ok: false, error: { kind: "sandbox" } });
    expect(received).toHaveLength(bytes === 1 ? 32 : 2);
  }
});

test("an unavailable WASM asset fails acquisition without package fallback", async () => {
  const runtime = await import("@earendil-works/pi-codemode");
  const load = runtime.loadQuickJSWasm;
  const missing = spyOn(runtime, "loadQuickJSWasm").mockImplementation(() =>
    load("/nonexistent/tenet/quickjs.wasm"),
  );
  try {
    const error = await Effect.runPromise(Effect.scoped(reviewSandbox()).pipe(Effect.flip));
    expect(error._tag).toBe("CheckError");
    expect(missing).toHaveBeenCalledTimes(1);
  } finally {
    missing.mockRestore();
  }
});
