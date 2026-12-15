import { Effect, Layer } from "effect";
import { afterEach, expect, mock, spyOn, test } from "bun:test";
import * as Pi from "@earendil-works/pi-ai";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import schema from "../schemas/check.schema.json";
import { main, type Exit } from "../src/cli/index.ts";
import * as provider from "../src/cli/review.ts";
import { effectiveRequirement, openProject } from "../src/contracts/index.ts";
import type { CheckReport } from "../src/evidence/index.ts";
import { standards } from "../src/packs/index.ts";
import type { StreamFn, ReviewProvider } from "../src/review/index.ts";
import * as sandbox from "../src/sandbox/index.ts";

const validate = new Ajv2020({ strict: true }).compile<CheckReport>(schema);
const roots: string[] = [];
const path = "pkg/.contracts/cleanup/CONTRACT.md";
const file = "pkg/handle.txt";
const authority = "universal@1#policy-authority";
const clause = "cleanup#close";
const original = "Close every handle before returning.";
const revised = "Before returning, close every handle.";

let model: ReviewProvider = {};
let isolation = sandbox.SandboxLive;
afterEach(() => {
  isolation = sandbox.SandboxLive;
  model = {};
  mock.restore();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function contract(text: string, scope = "handle.txt") {
  return `---
id: cleanup
owner: storage
kind: function
governs: ["${scope}"]
checks: {close: ["/bin/sh", "check.sh"]}
---
## Cleanup {#close}
${text}`;
}

const defect = {
  path: file,
  line: 1,
  column: 1,
  anchor: "open",
  code: "leak",
  severity: "error",
  message: "Leaked handle",
  observed: "Handle left open",
  expected: "Close the handle",
  consequence: "Handles accumulate",
  guidance: "Close on return",
};
const failure = JSON.stringify({ ok: false, defects: [defect] });

function repository(scope?: string, state = "closed") {
  const root = mkdtempSync(join(tmpdir(), "tenet-authority-"));
  roots.push(root);
  function git(...args: string[]) {
    const result = Bun.spawnSync(
      ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
      { cwd: root },
    );
    expect(result.exitCode, result.stderr.toString()).toBe(0);
  }
  git("init", "--quiet", "--template=");
  mkdirSync(join(root, "pkg/.contracts/cleanup"), { recursive: true });
  writeFileSync(join(root, path), contract(original, scope));
  writeFileSync(join(root, file), state);
  writeFileSync(
    join(root, "pkg/check.sh"),
    `read state < handle.txt
if [ "$state" = closed ]; then echo '{"ok":true}'; else echo '${failure}'; fi\n`,
  );
  git("add", ".");
  git("commit", "--quiet", "--no-gpg-sign", "-m", "Require cleanup");
  return root;
}

async function invoke(root: string, args: string[], expected: Exit) {
  let out = "";
  let err = "";
  const io = { cwd: () => root, out: (s: string) => (out += s), err: (s: string) => (err += s) };
  const services = { provider: model, sandbox: isolation };
  const code = await Effect.runPromise(main(args, version, io, services));
  expect(code, err || out.slice(0, 300)).toBe(expected);
  if (expected === 0) expect(err).not.toContain("Leaked handle");
  return out;
}

async function check(root: string, expected: Exit, full = false) {
  const args = ["check", "--base", "HEAD", "--json"];
  if (!full) args.push("--mechanical");
  const report: unknown = JSON.parse(await invoke(root, args, expected));
  if (!validate(report)) throw new Error(JSON.stringify(validate.errors));
  return report;
}

function declaredCheck() {
  const prepare: typeof sandbox.prepare = (view, command) =>
    sandbox.prepare(view, command).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          const handle = command.files.find((f) => f.path === file);
          const unavailable = error.message.includes("Isolation unavailable");
          if (!unavailable || !handle || command.argv[1] !== "check.sh")
            return yield* Effect.fail(error);
          const bytes = yield* view.bytes(handle.entry.hash).pipe(Effect.orDie);
          const stdout =
            new TextDecoder().decode(bytes).trim() === "closed" ? '{"ok":true}' : failure;
          const output = { code: 0, stdout, stderr: "", truncated: false };
          const result: sandbox.Result = { end: "exit", ...output };
          return { identity: view.id.slice(3), run: () => Effect.succeed(result) };
        }),
      ),
    );
  isolation = Layer.succeed(sandbox.SandboxService, { prepare });
}

test("deleting a local guarantee exposes the concealed head defect and preserves base text for ask", async () => {
  const root = repository();
  declaredCheck();
  rmSync(join(root, path));
  writeFileSync(join(root, file), "open\n");
  const { findings } = await check(root, 1);
  const [finding] = findings;
  if (!finding) throw new Error("Missing authority finding");
  expect(findings).toHaveLength(1);
  expect(finding.clause).toBe(authority);
  expect(finding.message).toContain("Leaked handle");
  expect(finding.observed).toContain("Affected owners — storage");
  const answer = await invoke(root, ["ask", finding.ask], 0);
  expect(answer).toContain(original);
  expect(answer).toContain("base/head");
});

test("an owner decision bound to the prior requirement authorizes retirement", async () => {
  const root = repository();
  declaredCheck();
  const options = { root, base: "HEAD", overlay: [], cache: null };
  const project = openProject(options, standards);
  const requirement = Effect.flatMap(project, (p) => effectiveRequirement(p.base.policy, clause));
  const from = await Effect.runPromise(Effect.scoped(requirement));
  writeFileSync(
    join(root, "pkg/.contracts/decisions.yaml"),
    `decisions:
  - id: retire
    owner: storage
    replaces: ["${clause}"]
    successor: []
    reason: The runtime now owns cleanup.
    from: "${from}"`,
  );
  rmSync(join(root, path));
  expect((await check(root, 0)).findings).toEqual([]);
});

test("removing a governed path without authorization blocks even with unchanged code", async () => {
  const root = repository();
  writeFileSync(join(root, path), contract(original, "other.txt"));
  const { findings } = await check(root, 1);
  expect(findings).toMatchObject([{ clause: authority, observed: expect.stringContaining(file) }]);
});

function reply(calls: Pi.ToolCall[]) {
  const stream = Pi.createAssistantMessageEventStream();
  const reason = calls.length ? "toolUse" : "stop";
  const message = Pi.fauxAssistantMessage(calls.length ? calls : "Done", { stopReason: reason });
  stream.push({ type: "done", reason, message });
  stream.end(message);
  return stream;
}

function citation(side: string, quote: string, line = 9) {
  const endColumn = quote.length + 1;
  return { side, path, quote, startLine: line, endLine: line, startColumn: 1, endColumn };
}

function assignment(messages: Parameters<StreamFn>[1]["messages"]) {
  const content = messages.find((m) => m.role === "user")?.content;
  const text =
    typeof content === "string" ? content : content?.find((c) => c.type === "text")?.text;
  const id = text?.match(/"id":"([^"]+)"/u)?.[1];
  if (!id || !text?.includes(authority)) throw new Error("Missing authority assignment");
  return id;
}

const weaker = "Close handles when convenient.";

type Citations = ReturnType<typeof citation>[];
function proposal(id: string, challenge: boolean, citations: Citations) {
  return Pi.fauxToolCall("submit", {
    id,
    outcome: challenge ? "confirmed" : "violated",
    citations: challenge ? citations : [citation("base", original), citation("head", weaker)],
    summary: "The new clause permits a return with an open handle.",
    defects: [{ ...defect, path, line: 9, anchor: weaker, observed: weaker, expected: original }],
  });
}

function reviewer(citations: Citations, weakening = false) {
  const config = Effect.runSync(provider.reviewOptions({ OPENAI_API_KEY: "fixture" }));
  if (!config) throw new Error("Missing scripted provider");
  const stream: StreamFn = (...[, { messages }]) => {
    const turn = messages.filter((m) => m.role === "assistant").length;
    const id = assignment(messages);
    if (Pi.getCurrentTools(messages).some((t) => t.name === "review")) {
      if (!turn) return reply([Pi.fauxToolCall("review", { id, role: "reviewer" })]);
      if (weakening && turn === 1)
        return reply([Pi.fauxToolCall("review", { id, role: "challenger" })]);
      return reply([]);
    }
    if (turn) return reply([]);
    if (weakening) {
      const challenge = Pi.getCurrentSystemPrompt(messages).includes("Challenge independently");
      return reply([proposal(id, challenge, citations)]);
    }
    const summary = "Both require closure before return.";
    const result = { id, outcome: "holds", citations, summary, defects: [] };
    return reply([Pi.fauxToolCall("submit", result)]);
  };
  model = { stream };
  return spyOn(provider, "reviewOptions").mockReturnValue(Effect.succeed(config));
}

test("an independently confirmed wording change blocks under the authority clause", async () => {
  const root = repository("other.txt");
  writeFileSync(join(root, path), contract(weaker, "other.txt"));
  const head = citation("head", weaker);
  const partial = reviewer([head], true);
  await check(root, 2, true);
  partial.mockRestore();
  reviewer([head, citation("base", original)], true);
  const { findings } = await check(root, 1, true);
  expect(findings).toMatchObject([{ clause: authority, observed: weaker }]);
});

test("equivalence needs both bodies and emits only the final authority result", async () => {
  const root = repository("other.txt");
  writeFileSync(join(root, path), contract(revised, "other.txt"));
  const head = citation("head", revised);
  const base = citation("base", original);
  const options = reviewer([head]);
  expect((await check(root, 2)).coverage.unverified).toBe(1);
  expect(options).not.toHaveBeenCalled();
  expect((await check(root, 2, true)).coverage.unverified).toBe(1);
  options.mockRestore();
  const heading = reviewer([base, citation("head", "## Cleanup {#close}", 8)]);
  await check(root, 2, true);
  heading.mockRestore();
  reviewer([base, head]);
  const out = await invoke(root, ["check", "--base", "HEAD", "--format", "jsonl"], 0);
  const lines = out.trim().split("\n");
  const events = lines.map((s): unknown => JSON.parse(s));
  expect(events).toMatchObject([
    { type: "progress", data: { outcome: "holds" } },
    { type: "result", report: { coverage: { holds: 1 } } },
  ]);
});

test("a split needs separate successor passages on cold and warm review", async () => {
  const root = repository("other.txt");
  const shared = "Keep handles safe.";
  const second = "Close on errors too.";
  const split = contract(
    shared + "\n" + revised + "\n## Errors {#errors}\n" + shared + "\n" + second,
    "other.txt",
  ).replace(
    "checks: {close:",
    'replaces: {errors: ["cleanup#close"]}\nchecks: {errors: ["/bin/sh", "check.sh"], close:',
  );
  writeFileSync(join(root, path), split);
  const base = citation("base", original);
  const partial = reviewer([base, citation("head", shared, 10)]);
  await check(root, 2, true);
  partial.mockRestore();
  reviewer([base, citation("head", revised, 11), citation("head", second, 14)]);
  for (const reused of [false, true]) {
    const result = await check(root, 0, true);
    expect(result.obligations).toMatchObject([{ clause: authority, outcome: "holds", reused }]);
  }
});

test("historical leaks stay off stderr after repair", async () => {
  const root = repository(undefined, "open");
  declaredCheck();
  writeFileSync(join(root, file), "closed");
  writeFileSync(join(root, path), contract(revised));
  reviewer([citation("base", original), citation("head", revised)]);
  await invoke(root, ["check", "--base", "HEAD"], 0);
});
