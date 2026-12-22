import {
  CodemodeSandbox,
  loadQuickJSWasm,
  type CodemodeResult,
  type CodemodeRun,
  type CodemodeRunOptions,
  type CodemodeSandboxOptions,
} from "@earendil-works/pi-codemode";
import { parseCodemodeSource } from "@earendil-works/pi-codemode/source";
import { Effect, Schema as S } from "effect";
import wasmPath from "quickjs-wasi/quickjs.wasm" with { type: "file" };
import { ClaimRef } from "../journal/protocol.ts";
import { decode, problem } from "../../check/index.ts";

export const limits = Object.freeze({
  workers: 6,
  memoryLimitBytes: 64 * 1024 * 1024,
  timeoutMs: 5000,
  calls: 32,
  nestedBytes: 256 * 1024,
  inputBytes: 16 * 1024,
  outputTokens: 1024,
});
const Item = S.Struct({
  id: S.NonEmptyString.check(S.isMaxLength(256)),
  start: S.Natural,
  end: S.Natural,
});
const key = S.String.check(S.isPattern(/^c(?:[1-9]|[12][0-9]|3[0-2])$/u));
export const Selection = S.Struct({ key, ...Item.fields });
export const Candidates = S.Struct({
  items: S.Array(S.Struct({ id: Item.fields.id, text: S.String })).check(S.isMaxLength(256)),
  complete: S.Boolean,
});
export const Response = S.Struct({ key, claim: ClaimRef, ...Candidates.fields });
const ClaimSelection = S.Struct({ claim: ClaimRef, items: S.Tuple([Item]) });
const valid = S.decodeUnknownOption(S.Union([Selection, ClaimSelection]), {
  onExcessProperty: "error",
});
export const source = Effect.fnUntraced(function* (raw: unknown, remaining: number) {
  const { code } = yield* decode(S.Struct({ code: S.NonEmptyString }), raw);
  if (Buffer.byteLength(code) > limits.inputBytes || !Number.isFinite(remaining) || remaining < 1)
    return yield* problem("Script exceeds review limits");
  const parsed = yield* Effect.try({
    try: () => parseCodemodeSource(code),
    catch: () => problem("Invalid script options"),
  });
  const options = {
    timeout_ms: Math.min(
      Math.floor(remaining),
      limits.timeoutMs,
      parsed.options.timeoutMs ?? limits.timeoutMs,
    ),
    max_output_tokens: Math.min(
      limits.outputTokens,
      parsed.options.maxOutputTokens ?? limits.outputTokens,
    ),
  };
  return { code: "// @options: " + JSON.stringify(options) + "\n" + parsed.code };
});

function denied(): CodemodeResult {
  return {
    ok: false,
    error: { kind: "sandbox", message: "Review sandbox limit" },
    output: [],
    calls: [],
  };
}
function bounded(result: CodemodeResult, overflow: boolean, replies: unknown[]): CodemodeResult {
  if (overflow || result.output.length) return denied();
  if (!result.ok) return result;
  if (Object.keys(result.storeWrites.set).length || result.storeWrites.delete.length)
    return denied();
  if (!result.calls.length)
    return typeof result.value === "string" && replies.includes(result.value) ? result : denied();
  const value = resolveSelection(result.value, replies);
  return value ? { ...result, value } : denied();
}
function resolveSelection(raw: unknown, replies: unknown[]) {
  const parsed = valid(raw);
  if (parsed._tag === "None") return;
  const pick = parsed.value;
  if ("key" in pick) return pick;
  const [item] = pick.items;
  const matches = replies
    .filter(S.is(Response))
    .filter((r) => r.claim === pick.claim && r.items.some((candidate) => candidate.id === item.id));
  const response = matches[0];
  if (!response || matches.length !== 1) return;
  return { key: response.key, ...item };
}
function sizeOf(value: unknown) {
  const size = Effect.runSyncExit(
    Effect.sync(() => Buffer.byteLength(JSON.stringify(value) ?? "")),
  );
  return size._tag === "Success" ? size.value : Infinity;
}
function launch(start: CodemodeSandbox["start"], code: string, options: CodemodeRunOptions) {
  const stop = new AbortController();
  const signal = options.signal ? AbortSignal.any([stop.signal, options.signal]) : stop.signal;
  let remaining = limits.nestedBytes;
  const replies: unknown[] = [];
  const run = start(code, {
    ...options,
    signal,
    timeoutMs: Math.min(limits.timeoutMs, options.timeoutMs ?? limits.timeoutMs),
    onCall(call) {
      if (call.id > limits.calls || sizeOf(call.args) > limits.inputBytes) return stop.abort();
      options.onCall(call);
    },
  });
  return {
    get finished() {
      return run.finished;
    },
    result: run.result.then((result) => bounded(result, stop.signal.aborted, replies)),
    deliver(seq, now, id, outcome) {
      remaining -= sizeOf(outcome);
      if (remaining < 0) return stop.abort();
      if (outcome.ok) replies.push(outcome.value);
      run.deliver(seq, now, id, outcome);
    },
  } satisfies CodemodeRun;
}

class ReviewSandbox extends CodemodeSandbox {
  private readonly exits = new Set<Promise<void>>();
  private workers = 0;
  private stopped = false;
  constructor(settings: CodemodeSandboxOptions) {
    super({
      ...settings,
      acquireWorker: () => {
        if (this.stopped || this.workers >= limits.workers)
          return Effect.runSync(Effect.fail(problem("Review sandbox limit")));
        this.workers++;
        return () => {
          this.workers--;
        };
      },
      onWorkerStarted: (exited) => {
        this.exits.add(exited);
        void exited.then(() => this.exits.delete(exited));
      },
    });
  }
  get active() {
    return this.workers;
  }
  // Only Pi's journaled start/deliver protocol may launch a VM.
  override execute() {
    return Promise.resolve(denied());
  }
  override start(code: string, options: CodemodeRunOptions): CodemodeRun {
    if (this.stopped || Buffer.byteLength(code) > limits.inputBytes)
      return { finished: true, result: Promise.resolve(denied()), deliver() {} };
    return launch(super.start.bind(this), code, options);
  }
  override async close() {
    this.stopped = true;
    await super.close();
    await Promise.all(this.exits);
  }
}
export function reviewSandbox() {
  return Effect.acquireRelease(
    Effect.gen(function* () {
      const path = yield* decode(S.NonEmptyString, wasmPath);
      const settings: CodemodeSandboxOptions = {
        wasm: yield* Effect.tryPromise({
          try: () => loadQuickJSWasm(path),
          catch: () => problem("QuickJS unavailable"),
        }),
        memoryLimitBytes: limits.memoryLimitBytes,
        timeoutMs: limits.timeoutMs,
      };
      settings.workerUrl = Bun.embeddedFiles.length
        ? "./src/review/codemode-worker.ts"
        : new URL("../codemode-worker.ts", import.meta.url);
      return new ReviewSandbox(settings);
    }),
    (pool) => Effect.promise(() => pool.close()),
  );
}
