import { afterEach, beforeEach, expect, test } from "bun:test";
import { Effect } from "effect";
import * as Pi from "@earendil-works/pi-ai";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import * as R from "../src/review/index.ts";
import { storageLayer, StorageService } from "../src/storage/index.ts";

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-expiry-"));
  fs.mkdirSync(join(root, ".contracts/api"), { recursive: true });
  fs.writeFileSync(
    join(root, ".contracts/api/CONTRACT.md"),
    '---\nid: api\nkind: package\nowner: team\ngoverns: ["*.ts"]\n---\n## Enable by default {#enabled}',
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function reply(call?: Pi.ToolCall) {
  const stream = Pi.createAssistantMessageEventStream();
  const reason = call ? "toolUse" : "stop";
  const message = Pi.fauxAssistantMessage(call ? [call] : "Done", { stopReason: reason });
  stream.push({ type: "done", reason, message });
  stream.end(message);
  return stream;
}

function submit({ id, target: path }: C.Obligation, outcome: string) {
  const quote = outcome === "holds" ? "true" : "false";
  const citation = {
    side: "head",
    path,
    startLine: 1,
    startColumn: 21,
    endLine: 1,
    endColumn: 21 + quote.length,
    quote,
  };
  const defect = {
    path,
    line: 1,
    column: 21,
    anchor: "false",
    code: "disabled",
    severity: "error",
    message: "Disabled flag",
    observed: "False",
    expected: "True",
    consequence: "Lost access",
    guidance: "Enable it",
  };
  return Pi.fauxToolCall("submit", {
    id,
    outcome,
    summary: "The flag defaults to " + quote,
    citations: [citation],
    defects: outcome === "holds" ? [] : [defect],
  });
}

function scheduling(messages: Pi.TranscriptContext["messages"]) {
  const content = messages.find((m) => m.role === "user")?.content;
  const text =
    typeof content === "string" ? content : content?.find((c) => c.type === "text")?.text;
  const assignment: unknown = JSON.parse(text ?? "");
  if (!assignment || typeof assignment !== "object") throw new Error("Missing assignment");
  return "schedulingOnly" in assignment ? JSON.stringify(assignment.schedulingOnly) : "";
}

const choice = { model: { provider: "faux", modelId: "faux-1" }, thinkingLevel: "off" } as const;
const options: R.ReviewOptions = {
  coordinator: choice,
  tiers: { fast: choice, standard: choice, deep: choice },
  classify: false,
  limits: { maxSpawns: 10, maxConcurrency: 4, maxTokens: 1e6, maxWallMs: 5000, maxUsd: 1 },
};

function provider(
  items: readonly C.Obligation[],
  fixed: boolean,
  seen: string[],
): R.ReviewProvider {
  const tasks = items.flatMap((item) => {
    if (fixed && item.target === "a.ts") return [{ item, outcome: "holds" }];
    return [
      { item, outcome: "violated" },
      { item, outcome: "confirmed" },
    ];
  });
  return {
    stream(...[, { messages }]) {
      const initial = !messages.some((m) => m.role === "assistant");
      const task = tasks[0];
      if (Pi.getCurrentTools(messages).some((tool) => tool.name === "review")) {
        if (initial) seen.push(scheduling(messages));
        if (!task) return reply();
        const role = task.outcome === "confirmed" ? "challenger" : "reviewer";
        return reply(Pi.fauxToolCall("review", { id: task.item.id, role }));
      }
      if (!initial || !task) return reply();
      tasks.shift();
      return reply(submit(task.item, task.outcome));
    },
  };
}

const check = Effect.fnUntraced(function* (run: string, fixed: boolean, hints?: R.AdvisoryHint[]) {
  fs.writeFileSync(join(root, "a.ts"), "export const flag = " + fixed + ";");
  const store = yield* StorageService;
  const project = yield* C.openProject({ root, overlay: [], base: null, cache: null }, []);
  const inventory = yield* C.compile(project, "all", "full");
  const seen: string[] = [];
  const pi = provider(R.selectSemantic(inventory), fixed, seen);
  const result = yield* R.execute({
    project,
    inventory,
    emit: () => Effect.void,
    options,
    playbook: hints ?? (yield* store.readPlaybook()).entries,
  }).pipe(Effect.provide(R.reviewProviderLayer(pi)));
  expect(result.error).toBeNull();
  const sealed = yield* E.seal(run, inventory, result.results, { total_ms: 1 }, result.end);
  expect(sealed.report.coverage.unverified).toBe(0);
  expect(sealed.report.coverage.holds).toBe(fixed ? 1 : 0);
  yield* store.publish(sealed);
  expect(seen).toHaveLength(1);
  return seen.join("");
}, Effect.scoped);

type Scenario = Generator<Effect.Effect<unknown, unknown, StorageService>, void, never>;
function reviewTest(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.provide(Effect.gen(body), storageLayer(root))));
}

function markdown() {
  return fs.readFileSync(join(root, ".tenet/playbook.md"), "utf8");
}

reviewTest(
  "a verified correction expires recurring advice in the file and the next review",
  function* () {
    yield* check("R1", false);
    yield* check("R2", false);
    expect(markdown()).toContain("a.ts");
    const correction = yield* check("R3", true);
    const corrected = markdown();
    const next = yield* check("R4", true);
    expect(next).not.toContain("recurring_violation");
    expect(corrected).not.toContain("a.ts");
    expect(markdown()).not.toContain("a.ts");
    expect(correction).not.toContain("recurring_violation");
    yield* check("R5", false);
    expect(markdown()).not.toContain("a.ts");
  },
);

reviewTest("a correction leaves a second subject's recurring violation intact", function* () {
  fs.writeFileSync(join(root, "b.ts"), "export const flag = false;");
  yield* check("R1", false);
  yield* check("R2", false);
  expect(markdown()).toContain("a.ts");
  expect(markdown()).toContain("b.ts");
  yield* check("R3", true);
  expect(markdown()).not.toContain("a.ts");
  expect(markdown()).toContain("b.ts");
  const store = yield* StorageService;
  const latest = yield* store.read("R3");
  const violation = (yield* store.readPlaybook()).entries.find(
    (e) => e.kind === "recurring_violation",
  );
  expect(violation?.evidence).toEqual(latest?.report.findings[0]?.evidence);
  const next = yield* check("R4", true);
  expect(next).toContain("b.ts");
  expect(next).not.toContain("a.ts");
});

reviewTest(
  "the serialized scheduling payload fits 2,000 bytes and favors frequent observations",
  function* () {
    const hints = Array.from({ length: 60 }, (...[, i]): R.AdvisoryHint => ({
      kind: "recurring_violation",
      clause: "api#enabled",
      paths: ["a.ts"],
      occurrences: i + 2,
      note: '観察🔍"'.repeat(18) + "rank-" + i,
    }));
    const payload = yield* check("R1", false, hints);
    expect(Buffer.byteLength(payload, "utf8")).toBeLessThanOrEqual(2_000);
    expect(payload).toContain("rank-59");
    expect(payload).not.toContain("rank-0");
  },
);
