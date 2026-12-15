import { Effect, Layer } from "effect";
import { afterEach, expect, mock, spyOn, test } from "bun:test";
import {
  createAssistantMessageEventStream,
  fauxAssistantMessage,
  fauxToolCall,
  getCurrentTools,
  type ToolCall,
} from "@earendil-works/pi-ai";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import { main } from "../src/cli/index.ts";
import * as policy from "../src/cli/review.ts";
import * as mechanical from "../src/mechanical/index.ts";
import { analyzers } from "../src/packs/index.ts";
import type { StreamFn, ReviewProvider } from "../src/review/index.ts";
import * as sandbox from "../src/sandbox/index.ts";
import { openHistory } from "../src/storage/index.ts";

const roots: string[] = [];
const path = "pkg/flag.ts";
const quote = "export const enabled = true;";
const offline = expect.objectContaining({
  clause: "api#enabled",
  outcome: "unverified",
  reason: "Semantic review requires a configured model provider",
});

let model: ReviewProvider = {};
let isolation = sandbox.SandboxLive;
afterEach(() => {
  isolation = sandbox.SandboxLive;
  model = {};
  mock.restore();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(pack = "universal@1") {
  const root = mkdtempSync(join(tmpdir(), "tenet-review-cli-"));
  roots.push(root);
  mkdirSync(join(root, "pkg"));
  writeFileSync(join(root, path), quote);
  writeFileSync(
    join(root, "tenet.toml"),
    `version = 1\n[pack]\nuse = ["${pack}"]\n[policy]\nprofile = "strict"\n`,
  );
  const dir = join(root, ".contracts", "api");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "CONTRACT.md"),
    `---\nid: api\nkind: package\nowner: team\ngoverns: ["${path}"]\n---\n## Enable by default {#enabled}`,
  );
  return root;
}

async function invoke(root: string, args: string[], receive?: (line: string) => void) {
  let out = "";
  let err = "";
  function write(line: string) {
    out += line;
    receive?.(line);
  }
  const io = { cwd: () => root, out: write, err: (s: string) => (err += s) };
  const services = { provider: model, sandbox: isolation };
  const code = await Effect.runPromise(main(["check", "--all", ...args], version, io, services));
  return { code, out, err };
}

test("provider selection, routing and spend limits never serialize credentials", () => {
  const keys = { OPENAI_API_KEY: "secret-1", ANTHROPIC_API_KEY: "secret-2" };
  expect(Effect.runSync(policy.reviewOptions({ OPENROUTER_API_KEY: " " }))).toBeUndefined();
  const direct = Effect.runSync(policy.reviewOptions({ ...keys, TENET_CLASSIFY: "true" }));
  expect(direct).toMatchObject({
    classify: false,
    coordinator: { model: { provider: "anthropic" } },
  });
  const env = { ...keys, OPENROUTER_API_KEY: "secret-3" };
  const defaults = Effect.runSync(policy.reviewOptions(env));
  expect(JSON.stringify(defaults)).not.toContain("secret-");
  expect(() =>
    Effect.runSync(policy.reviewOptions({ ...env, TENET_REVIEW_MODEL: "secret-2" })),
  ).toThrow();
  expect(defaults).toMatchObject({
    coordinator: { model: { provider: "openrouter" } },
    classify: true,
    limits: { maxTokens: 200_000, maxUsd: 5, maxSpawns: 32, maxWallMs: 120_000, maxConcurrency: 4 },
  });
  for (const value of ["0", "false"]) {
    const settings = Effect.runSync(policy.reviewOptions({ ...env, TENET_CLASSIFY: value }));
    expect(settings?.classify).toBe(false);
  }
  for (const bad of [
    { TENET_MAX_TOKENS: "2.5" },
    { TENET_MAX_WALL_MS: "-1" },
    { TENET_MAX_USD: "Infinity" },
  ]) {
    expect(() => Effect.runSync(policy.reviewOptions({ ...env, ...bad }))).toThrow("TENET_");
  }
  expect(
    Effect.runSync(
      policy.reviewOptions({
        OPENAI_API_KEY: "secret-1",
        TENET_MAX_TOKENS: "1000",
        TENET_MAX_USD: ".2",
        TENET_MAX_WALL_MS: "750",
        TENET_COORDINATOR_MODEL: "gpt-4.1-mini",
        TENET_REVIEW_MODEL: "gpt-4.1",
        TENET_CHALLENGE_MODEL: "gpt-5.4",
      }),
    ),
  ).toMatchObject({
    classify: false,
    coordinator: { model: { provider: "openai", modelId: "gpt-4.1-mini" } },
    tiers: { standard: { model: { modelId: "gpt-4.1" } }, deep: { model: { modelId: "gpt-5.4" } } },
    limits: { maxTokens: 1000, maxUsd: 0.2, maxWallMs: 750 },
  });
});

test("only full semantic checks consult provider settings and offline gaps retain proofs", async () => {
  const root = fixture();
  const resolve = spyOn(policy, "reviewOptions").mockReturnValue(Effect.succeed(undefined));
  expect((await invoke(root, ["--mechanical"])).code).toBe(0);
  const noTarget = JSON.stringify([{ path, text: null }]);
  expect((await invoke(root, ["--overlay", noTarget])).code).toBe(0);
  expect(resolve).not.toHaveBeenCalled();
  const { code, out, err } = await invoke(root, ["--format", "json"]);
  expect(code).toBe(2);
  expect(err).toContain("Sealing");
  expect(JSON.parse(out)).toMatchObject({
    cost_usd: 0,
    coverage: { unverified: 1, violated: 0, excluded: 0 },
    obligations: expect.arrayContaining([
      expect.objectContaining({ clause: "universal@1#file-ceiling", outcome: "holds" }),
      offline,
    ]),
  });
  expect(existsSync(join(root, ".tenet", "sessions"))).toBe(false);
});

test("mechanical failure releases review waiting for missing assessments", async () => {
  spyOn(policy, "reviewOptions").mockReturnValue(Effect.succeed(undefined));
  spyOn(mechanical, "execute").mockReturnValueOnce(
    Effect.fail(new mechanical.MechanicalCheckError({ message: "Interrupted checks" })),
  );
  const { code, out } = await invoke(fixture(), ["--json"]);
  expect(code).toBe(3);
  expect(JSON.parse(out)).toMatchObject({
    complete: false,
    obligations: expect.arrayContaining([offline]),
  });
});

function submit(id: string) {
  const span = {
    side: "head",
    path,
    startLine: 1,
    startColumn: 1,
    endLine: 1,
    endColumn: quote.length + 1,
    quote,
  };
  return fauxToolCall("submit", {
    id,
    outcome: "holds",
    summary: "The flag defaults to true.",
    citations: [span],
    defects: [],
  });
}

function reply(calls: ToolCall[], gate: Promise<void>, cost: number) {
  const stream = createAssistantMessageEventStream();
  const reason = calls.length ? "toolUse" : "stop";
  const message = fauxAssistantMessage(calls.length ? calls : "Done", { stopReason: reason });
  message.usage.input = message.usage.totalTokens = 1;
  message.usage.cost.input = message.usage.cost.total = cost;
  void gate.then(() => {
    stream.push({ type: "done", reason, message });
    stream.end(message);
  });
  return stream;
}

function scripted(start: () => void, gate: Promise<void>) {
  const config = Effect.runSync(policy.reviewOptions({ OPENAI_API_KEY: "fixture" }));
  if (!config) throw new Error("Missing scripted provider");
  const stream: StreamFn = (...[, { messages }]) => {
    if (messages.some((m) => m.role === "assistant")) return reply([], gate, 0);
    const user = messages.find((m) => m.role === "user");
    const content = user?.content;
    const text =
      typeof content === "string" ? content : content?.find((c) => c.type === "text")?.text;
    const id = text?.match(/"id":"([^"]+)"/u)?.[1];
    if (!id) throw new Error("Missing assigned ID");
    if (getCurrentTools(messages).some((t) => t.name === "review")) {
      start();
      return reply([fauxToolCall("review", { id, role: "reviewer" })], gate, 0.25);
    }
    return reply([submit(id)], gate, 0.125);
  };
  const calls = mock(stream);
  model = { stream: calls };
  spyOn(policy, "reviewOptions").mockReturnValue(Effect.succeed(config));
  return calls;
}

function pendingViolation(started: Promise<void>) {
  const root = fixture("typescript@1");
  writeFileSync(join(root, "pkg/index.ts"), "const hidden = true;");
  writeFileSync(join(root, "pkg/package.json"), "{}");
  writeFileSync(
    join(root, "pkg/tsconfig.json"),
    '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
  );
  const gate = Effect.promise(() => started);
  const inspect = analyzers.inspect;
  spyOn(analyzers, "inspect").mockImplementation((ctx, item) =>
    item.target === "pkg/index.ts" ? Effect.andThen(gate, inspect(ctx, item)) : inspect(ctx, item),
  );
  isolation = Layer.succeed(sandbox.SandboxService, {
    prepare: (view, { argv: [name] }) =>
      Effect.succeed({
        identity: Bun.SHA256.hash(view.id + name, "hex"),
        run: () =>
          Effect.sync((): sandbox.Result => {
            const stdout = name === "oxlint" ? '{"diagnostics":[],"number_of_files":2}' : "";
            return { end: "exit", code: 0, stdout, stderr: "", truncated: false };
          }),
      }),
  });
  return root;
}

async function published(root: string) {
  const history = await Effect.runPromise(openHistory(root));
  const sealed = await Effect.runPromise(history.read(null));
  if (!sealed) throw new Error("Missing published report");
  const { report } = sealed;
  const session = await Effect.runPromise(history.sessionPath(report.run));
  expect(session).toBe(join(root, ".tenet", "runs", report.run, "pi"));
  if (!session) throw new Error("Missing session");
  expect(readdirSync(session).length).toBeGreaterThan(0);
  expect(existsSync(join(root, ".tenet", "sessions", report.run))).toBe(false);
  return report;
}

test("an unrelated violation streams while Pi is blocked, then the identical run reuses its proof", async () => {
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const diagnostic = Promise.withResolvers<number>();
  const root = pendingViolation(started.promise);
  const calls = scripted(started.resolve, resume.promise);
  const start = performance.now();
  const running = invoke(root, ["--format", "jsonl"], (line) => {
    if (line.includes('"type":"progress"') && line.includes('"path":"pkg/index.ts"'))
      diagnostic.resolve(performance.now() - start);
  });
  const timeout = setTimeout(() => diagnostic.resolve(Infinity), 5000);
  try {
    expect(await diagnostic.promise).toBeLessThan(2000);
    expect(calls).toHaveBeenCalledTimes(1);
  } finally {
    clearTimeout(timeout);
    started.resolve();
    resume.resolve();
    await running;
  }
  const { code, out, err } = await running;
  expect(code, err).toBe(1);
  const report = await published(root);
  expect(JSON.parse(out.trim().split("\n").pop() ?? "")).toEqual({
    schema: "tenet.event/2",
    run: report.run,
    type: "result",
    report,
  });
  expect(report.cost_usd).toBe(0.375);
  expect(report.findings.map((f) => f.path)).toEqual(["pkg/index.ts"]);
  expect(report.obligations.find((o) => o.clause === "api#enabled")).toMatchObject({
    outcome: "holds",
    reused: false,
  });
  calls.mockClear();
  const warm = await invoke(root, ["--json"]);
  expect(warm.code, warm.err).toBe(1);
  expect(calls).not.toHaveBeenCalled();
  expect(JSON.parse(warm.out)).toMatchObject({
    cost_usd: 0,
    obligations: expect.arrayContaining([
      expect.objectContaining({ clause: "api#enabled", outcome: "holds", reused: true }),
    ]),
  });
});
