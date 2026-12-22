import { expect, test } from "bun:test";
import { join } from "node:path";
import { Effect } from "effect";
import {
  fauxAssistantMessage,
  fauxToolCall as call,
  lazyStream,
  type AssistantMessageEvent,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { ChecklistDoc, parse } from "../../src/check/index.ts";
import { check as cliCheck } from "../../src/cli/check.ts";
import { renderer } from "../../src/cli/progress.ts";
import { readTraceSidecar } from "../../src/cli/trace-sidecar.ts";
import {
  inspectTranscript,
  scanArchive,
  type StreamFn,
  type Transcript,
} from "../../src/review/index.ts";
import { openHistory } from "../../src/storage/index.ts";
import { tree } from "../../src/storage/sessions.ts";
import { scoped } from "../fixture.ts";
import { partial } from "./challenge.ts";
import { check, fixture, options, parsedResults, pass, reply, script } from "./harness.ts";

const secret = "ghp_examplecredential123456789";

function delegated(ctx: TranscriptContext) {
  const response = partial(ctx);
  const block = response.content[0];
  if (block?.type === "toolCall" && !parsedResults(ctx).length) block.id = "shared/" + secret;
  response.content.unshift(
    { type: "thinking", thinking: "private reasoning", thinkingSignature: "private signature" },
    { type: "text", text: "visible " + secret },
  );
  return response;
}

function verifyProjection(view: Transcript) {
  const turns = Object.values(view.turns);
  const tools = turns.flatMap((t) => t.tools);
  const encoded = JSON.stringify(view);
  expect(encoded).not.toContain(secret);
  expect(encoded).not.toContain("private reasoning");
  expect(encoded).not.toContain("private signature");
  expect(new Set(view.chunks).size).toBe(view.chunks.length);
  const ref = view.chunks.indexOf("visible [redacted]");
  expect(ref).toBeGreaterThanOrEqual(0);
  expect(turns.every((turn) => turn.textRefs.includes(ref))).toBeTrue();
  for (const c of Object.values(view.conversations)) {
    const instructions = c.systemRefs.map((i) => view.chunks[i]);
    expect(instructions.some((s) => s?.includes('"parameters"'))).toBeTrue();
    expect(c.promptRefs.length).toBeGreaterThan(0);
  }
  const shared = tools.filter((t) => t.id === "shared/[redacted]");
  expect(shared).toHaveLength(2);
  expect(new Set(shared.map((t) => t.resultRef)).size).toBe(2);
  for (const tool of tools) {
    expect(tool.resultRef).not.toBeNull();
    expect(view.chunks[tool.argsRef]).toBeString();
    if (tool.name === "read") expect(tool.decisions).toEqual([]);
  }
}

function verifyTurns(view: Transcript, doc: ChecklistDoc) {
  const reports = Object.values(view.turns).flatMap((turn) =>
    turn.tools.filter((t) => t.name === "report"),
  );
  expect(reports).toHaveLength(2);
  for (const [i, tool] of reports.entries()) {
    const d = doc.decisions[i];
    if (!d) throw Error("Missing decision");
    expect(tool.claims).toEqual([d.part.claim]);
    expect(tool.decisions).toEqual([{ id: d.id, outcome: "pass", claim: d.part.claim }]);
  }
  if (!doc.timings?.spans) throw Error("Missing sealed timings");
  for (const request of doc.timings.requests) {
    const turn = view.turns[request.conversation + "/" + request.entry];
    expect(turn?.usage?.output).toBeGreaterThan(0);
  }
  expect(
    doc.timings.spans.some((s) => s.name === "pi.durable.phase" && s.label === "report"),
  ).toBeTrue();
  expect(doc.timings.spans.some((s) => s.name === "tenet.check.publish")).toBeFalse();
}

test("verified coordinator and worker calls retain their own results and decisions", async () => {
  using repo = fixture("\n## Retries {#retry}\nNever retry.");
  const action = {
    cmd: "check",
    scope: "all",
    base: null,
    fresh: true,
    options,
    format: "json",
  } as const;
  const progress = renderer({ cwd: () => repo.root, out() {}, err() {} });
  const provider = { stream: script(delegated).stream };
  const report = await Effect.runPromise(
    cliCheck(repo.root, action, { provider }, progress, Date.now()),
  );
  expect(report.exit).toBe(0);
  const dir = join(repo.root, ".tenet/v2/runs", report.id);
  const before = tree(dir);
  await scoped(function* () {
    const history = yield* openHistory(repo.root, scanArchive);
    const archive = yield* history.read(report.run);
    const doc = yield* parse(ChecklistDoc, yield* archive.get(archive.seal.document));
    const view = yield* inspectTranscript(archive);
    verifyProjection(view);
    verifyTurns(view, doc);
    expect(yield* readTraceSidecar(repo.root, report.run)).not.toBeNull();
    expect((yield* Effect.result(inspectTranscript({ ...archive, links: [] })))._tag).toBe(
      "Failure",
    );
  });
  expect(tree(dir)).toEqual(before);
});

test("a paged result stops at the delivered bytes and the final page clears truncation", async () => {
  using repo = fixture();
  repo.write("mail.ts", "//" + "x".repeat(14000) + "\nexport const send=1");
  const f = script((ctx) => {
    const [policy, first, last] = parsedResults(ctx);
    const claim = "C1";
    if (!first)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("read", { claim, kind: "file", path: "mail.ts" }),
      );
    if (!last)
      return reply(call("read_tool_result", { handle: first.handle, cursor: first.cursor }));
    return reply(
      call("finish", { decide: [pass(claim, [...policy.refs, ...first.refs, ...last.refs])] }),
    );
  });
  const report = await check(repo.root, f.stream);
  const view = await inspect(repo.root, report.run);
  const tools = Object.values(view.turns).flatMap((t) => t.tools);
  const first = tools.find((t) => t.truncated);
  const last = tools.find((t) => t.name === "read_tool_result");
  if (!first || !last || first.resultRef === null || last.resultRef === null)
    throw Error("Missing delivery");
  expect(view.chunks[first.resultRef]).not.toContain("export const send");
  expect(view.chunks[last.resultRef]).toContain("export const send");
  expect(last.truncated).toBeFalse();
  expect(tools.find((t) => t.name === "finish")?.decisions[0]?.id).toBe("D1");
});

function inspect(root: string, run: string) {
  return scoped(function* () {
    const history = yield* openHistory(root, scanArchive);
    return yield* inspectTranscript(yield* history.read(run));
  });
}

async function* usage(events: AsyncIterable<AssistantMessageEvent>, cut: boolean) {
  for await (const event of events) {
    if (event.type === "done") {
      const m = event.message;
      m.usage.reasoning = 1;
      if (cut) {
        m.content.unshift({ type: "text", text: "x".repeat(33000) });
        m.usage.cacheRead = 91000;
        m.usage.totalTokens = 91000 + m.usage.output + m.usage.cacheWrite;
      }
    }
    yield event;
  }
}

test("compaction retains earlier turns and records reasoning counts separately", async () => {
  using repo = fixture();
  let turn = 0;
  const f = script(() => {
    if (turn === 1 || turn >= 4) return fauxAssistantMessage("prose");
    return reply(call("checklist", {}));
  });
  const stream: StreamFn = (model, context, settings) => {
    turn++;
    return lazyStream(model, async () => usage(f.stream(model, context, settings), turn === 3));
  };
  const report = await check(repo.root, stream);
  const view = await inspect(repo.root, report.run);
  const c = view.conversations[1];
  const summary = c?.compactions[0];
  if (!c || !summary) throw Error("Missing compaction");
  expect(view.chunks[summary.summaryRef]).toContain("<summary>");
  expect(c.promptRefs).not.toContain(summary.summaryRef);
  expect(summary.reason).toBeString();
  const turns = Object.values(view.turns);
  expect(turns.some((t) => t.entry < summary.entry && t.usage?.reasoning === 1)).toBeTrue();
  expect(turns.some((t) => t.entry > summary.entry)).toBeTrue();
});
