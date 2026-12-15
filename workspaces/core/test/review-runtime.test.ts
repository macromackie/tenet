import { Effect, Exit, Scope, Tracer } from "effect";
import assert from "node:assert/strict";
import { afterEach, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { resolve } from "node:path";
import * as Pi from "@earendil-works/pi-ai";
import schema from "../schemas/check.schema.json";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";
import * as R from "../src/review/index.ts";

const call = Pi.fauxToolCall;
let scope = Scope.makeUnsafe();
const run = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void));
  scope = Scope.makeUnsafe();
});

async function fixture(mechanical: "declared" | "tsc" | null = null) {
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const checks = mechanical === "declared" ? "checks: {test: [bun, test]}\n" : "";
  const text =
    '---\nid: api\nkind: package\nowner: team\ngoverns: ["pkg/src/**"]\n' +
    checks +
    "---\n## Enabled by default {#enabled}" +
    (checks ? "\n## Tests {#test}" : "");
  const overlay = [
    { path: ".contracts/api/CONTRACT.md", text },
    { path: "pkg/src/a.ts", text: "export const flag = true;" },
    { path: "pkg/src/b.ts", text: "export const flag = false;" },
  ];
  if (mechanical === "tsc") {
    const config = 'version = 1\n[pack]\nuse = ["typescript@1"]\n[policy]\nprofile = "strict"';
    overlay.push({ path: "tenet.toml", text: config }, { path: "pkg/tsconfig.json", text: "{}" });
  }
  const project = await run(C.openProject({ root, overlay, base: null, cache: null }, standards));
  const inventory = await run(C.compile(project, "all", "full"));
  const [a, b] = R.selectSemantic(inventory);
  assert(a && b);
  const events: E.Progress[] = [];
  const emit = (e: E.Progress) => Effect.sync(() => void events.push(e));
  return { project, inventory, a, b, events, emit };
}

function usage(total: number): Pi.Usage {
  const usage = Pi.fauxAssistantMessage("Done").usage;
  usage.cost.total = total;
  usage.cost.input = total;
  return usage;
}

function reply(calls: Pi.ToolCall[] = [], cost = 0) {
  const stream = Pi.createAssistantMessageEventStream();
  const reason = calls.length ? "toolUse" : "stop";
  const message = Pi.fauxAssistantMessage(calls.length ? calls : "Done", { stopReason: reason });
  message.usage = usage(cost);
  message.responseId = "gen-model";
  stream.push({ type: "done", reason, message });
  stream.end(message);
  return stream;
}

function options(stream: R.StreamFn): { stream: R.StreamFn; classifier?: Pi.ClassifierFunction } {
  return { stream };
}
function dispatch(job: R.ReviewJob, pi: R.ReviewProvider) {
  return Effect.provide(R.execute({ ...job, options: settings }), R.reviewProviderLayer(pi));
}
const model = { provider: "openrouter", modelId: "faux-1" };
const choice: R.ModelChoice = { model, thinkingLevel: "off" };
const settings: R.ReviewOptions = {
  coordinator: choice,
  tiers: { fast: choice, standard: choice, deep: choice },
  classify: true,
  limits: { maxSpawns: 10, maxConcurrency: 4, maxTokens: 1e6, maxWallMs: 5000, maxUsd: 5 },
};

function assessment({ id, target: path }: C.Obligation, outcome: string) {
  const quote = outcome === "holds" ? "true" : "false";
  const start = { side: "head", path, startLine: 1, endLine: 1, startColumn: 21 };
  const citation = { ...start, endColumn: start.startColumn + quote.length, quote };
  const defect: C.Defect = {
    path,
    line: 1,
    column: 21,
    anchor: "false",
    code: "disabled",
    severity: "error",
    message: "Flag disabled",
    observed: "False",
    expected: "True",
    consequence: "Users lose access",
    guidance: "Enable it",
  };
  return {
    id,
    outcome,
    summary: outcome === "confirmed" ? "Independent" : "Reviewer narrative",
    citations: [citation],
    defects: outcome === "holds" ? [] : [defect],
  };
}

function script(a: C.Obligation, b: C.Obligation, seen: Pi.TranscriptContext[]): R.StreamFn {
  return (...[, context]) => {
    seen.push(context);
    const { messages } = context;
    const prompt = Pi.getCurrentSystemPrompt(messages);
    const turn = messages.filter((m) => m.role === "assistant").length;
    if (prompt.includes("Coordinate semantic")) {
      if (!turn) return reply([call("classify", { id: a.id })], 0.3);
      if (turn === 1)
        return reply([a, b].map(({ id }) => call("review", { id, role: "reviewer" })));
      if (turn === 2) return reply([call("review", { id: b.id, role: "challenger" })]);
      return reply();
    }
    if (turn > 0) return reply();
    if (prompt.includes("Challenge independently"))
      return reply([call("submit", assessment(b, "confirmed"))]);
    const first = JSON.stringify(messages).includes(a.id);
    return reply([call("submit", first ? assessment(a, "holds") : assessment(b, "violated"))]);
  };
}

function checkPrefixes(seen: Pi.TranscriptContext[], id: string) {
  const roles = new Map<string, string[]>();
  for (const { messages } of seen) {
    const prompt = Pi.getCurrentSystemPrompt(messages);
    const tools = Pi.getCurrentTools(messages);
    const role = prompt.match(/# [^\n]+/u)?.[0] ?? "";
    const values = roles.get(role) ?? [];
    values.push(JSON.stringify([prompt, tools]));
    roles.set(role, values);
    expect(messages.filter((m) => m.role === "system")).toHaveLength(1);
    expect(messages[0]?.role).toBe("system");
    expect(prompt).not.toContain(id);
    const unique = prompt.includes("Coordinate semantic") ? ["classify", "review"] : ["submit"];
    expect(tools.map((t) => t.name)).toEqual(["checklist", "read", "search", ...unique]);
    if (prompt.includes("Challenge independently"))
      expect(JSON.stringify(messages)).not.toContain("Reviewer narrative");
  }
  expect(roles.size).toBe(3);
  for (const values of roles.values()) expect(new Set(values).size).toBe(1);
  expect([...roles.values()].map((v) => v.length).sort()).toEqual([2, 4, 4]);
}

test("parallel review seals only independent findings, charges Jev once and reuses every proof", async () => {
  const job = await fixture();
  const seen: Pi.TranscriptContext[] = [];
  const config = options(script(job.a, job.b, seen));
  config.classifier = async (model) => ({
    api: model.api,
    provider: model.provider,
    model: model.id,
    answers: { depth: { type: "choice", choice: "exclude", probabilities: {}, confidence: 1 } },
    usage: usage(0.003),
    responseId: "gen-jev",
    timestamp: 0,
    stopReason: "stop",
  });
  const spans: Tracer.Span[] = [];
  const tracer = Tracer.make({
    span(options) {
      const span = Tracer.nativeTracer.span(options);
      spans.push(span);
      return span;
    },
  });
  const result = await run(dispatch(job, config).pipe(Effect.withTracer(tracer)));
  const attrs = (name: string) =>
    Object.fromEntries(spans.find((s) => s.name === "tenet.review." + name)?.attributes ?? []);
  expect(attrs("classify")).toMatchObject({ generation_id: "gen-jev", cost_usd: 0.003 });
  const model = "openrouter/faux-1";
  expect(attrs("coordinator")).toMatchObject({ cost_usd: 0.3, effort: "off", model });
  expect(attrs("review")).toMatchObject({ role: "reviewer", responseId: "gen-model" });
  expect(attrs("challenge")).toMatchObject({ "obligation.id": job.b.id, role: "challenger" });
  const { results, end, costUsd } = result;
  expect(result.error).toBeNull();
  expect(results.map((r) => r.outcome).sort()).toEqual(["holds", "violated"]);
  expect(job.events).toHaveLength(2);
  expect(result.costUsd).toBe(0.303);
  const sealed = await run(E.seal("R1", job.inventory, results, { total_ms: 1 }, end, costUsd));
  expect(sealed.report.complete).toBe(true);
  expect(new Ajv2020({ strict: true }).compile(schema)(sealed.report)).toBe(true);
  checkPrefixes(seen, job.a.id);
  const warm = await run(dispatch(job, config).pipe(Effect.withTracer(tracer)));
  expect(warm.costUsd).toBe(0);
  expect(warm.results.filter((r) => "proof" in r && r.proof.trace.reused)).toHaveLength(2);
  expect(seen).toHaveLength(10);
  expect(spans.filter((s) => s.name === "tenet.review.classify")).toHaveLength(1);
});

test("unavailable classification falls back and an unchallenged proposal never blocks", async () => {
  const job = await fixture();
  const normal = script(job.a, job.b, []);
  const config = options((model, context, settings) => {
    if (
      Pi.getCurrentSystemPrompt(context.messages).includes("Challenge independently") &&
      !context.messages.some((m) => m.role === "assistant")
    )
      return reply([
        call("submit", { id: job.b.id, outcome: "disputed", reason: "Unknown default" }),
      ]);
    return normal(model, context, settings);
  });
  config.classifier = () =>
    Effect.runPromise(Effect.fail(new R.ReviewModelError({ message: "unavailable" })));
  const result = await run(dispatch(job, config));
  expect(result.results.map((r) => r.outcome).sort()).toEqual(["holds", "unverified"]);
  expect(result.costUsd).toBe(0.3);
});

test("Pi rejects forged assignments, escaped reads, role escalation and conflicting evidence", async () => {
  const job = await fixture("declared");
  const mechanical = job.inventory.items.find((o) => o.binding.kind === "declared");
  assert(mechanical);
  const valid = assessment(job.a, "holds");
  const id = job.a.id;
  const errors: string[] = [];
  const config = options((...[, { messages }]) => {
    const coordinator = Pi.getCurrentSystemPrompt(messages).includes("Coordinate semantic");
    if (messages.some((m) => m.role === "assistant")) {
      for (const m of messages) if (m.role === "toolResult" && m.isError) errors.push(m.toolName);
      return reply();
    }
    if (coordinator)
      return reply([
        call("submit", valid),
        call("shell", { command: "pwd" }),
        call("write", { path: "pkg/src/a.ts" }),
        call("review", { id: "unknown", role: "reviewer" }),
        call("review", { id: mechanical.id, role: "reviewer" }),
        call("review", { id, role: "reviewer" }),
      ]);
    return reply([
      call("review", { id, role: "reviewer" }),
      ...reads(job.a),
      call("read", { id, kind: "file", side: "head", path: "../a.ts" }),
      call("submit", { ...valid, id: job.b.id }),
      call("submit", {
        ...valid,
        citations: valid.citations.map((c) => ({ ...c, quote: "lie!" })),
      }),
      call("submit", valid),
      call("submit", { ...valid, summary: "changed" }),
    ]);
  });
  const result = await run(dispatch(job, config));
  expect(result.results.map((r) => r.outcome).sort()).toEqual(["holds", "unverified"]);
  expect(errors.sort().join(" ")).toBe(
    "read review review review shell submit submit submit submit write",
  );
});

function reads({ id, target }: C.Obligation) {
  return [
    call("checklist", {}),
    call("read", { id, kind: "file", side: "head", path: target }),
    call("read", { id, kind: "graph", side: "head", operation: "facts", input: target }),
    call("read", { id, kind: "diff", path: target }),
    call("search", { id, side: "head", term: "flag" }),
  ];
}

test("a new package tsc failure invalidates review of pkg/src/a.ts", async () => {
  const job = await fixture("tsc");
  const obligation = job.inventory.items.find(
    (o) => o.clause === "typescript@1#tsc" && o.target === "pkg",
  );
  assert(obligation);
  const { id } = obligation;
  const seen: Pi.TranscriptContext[] = [];
  const config = options(script(job.a, job.b, seen));
  const check = async (outcome: "holds" | "violated") => {
    const stdout = outcome === "holds" ? "" : "src/a.ts(1,21): error TS2322: Type mismatch.";
    const out = { stdout, stderr: "", code: stdout ? 2 : 0 };
    const [value] = await run(analyzers.decode("tsc", out, [obligation]));
    assert(value);
    if (stdout) expect(value.failures[0]?.path).toBe(job.a.target);
    const key = { name: "tsc", version: 1, input: "pkg" };
    const root = { key, hash: E.semanticDigest(value) };
    const trace = { value, root, reused: false, deps: [] };
    const proof = { obligation, verifier: "native:tsc", trace };
    const mechanical: R.ReviewJob["mechanical"] = (ids) =>
      Effect.succeed(ids.includes(id) ? [{ id, outcome, proof }] : []);
    const result = await run(dispatch({ ...job, mechanical }, config));
    return result.results.find((r) => r.id === job.a.id);
  };
  expect(await check("holds")).toMatchObject({ outcome: "holds" });
  expect(await check("holds")).toMatchObject({ proof: { trace: { reused: true } } });
  const calls = seen.length;
  expect(await check("violated")).toMatchObject({
    outcome: "holds",
    proof: { trace: { reused: false } },
  });
  expect(seen.length).toBeGreaterThan(calls);
});
