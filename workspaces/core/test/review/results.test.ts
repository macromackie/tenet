import { parsedResults, check, fixture, options, pass, reply, results, script } from "./harness.ts";
import { scoped } from "../fixture.ts";
import { expect, test, spyOn } from "bun:test";
import { Effect, Schema } from "effect";
import { fauxToolCall as call, fauxAssistantMessage } from "@earendil-works/pi-ai";
import { type ChecklistDoc, decode } from "../../src/check/index.ts";
import { parameters } from "../../src/review/inspection/declarations.ts";
import { Report } from "../../src/review/journal/protocol.ts";
import { openHistory } from "../../src/storage/index.ts";
import { hashBytes } from "../../src/snapshot/index.ts";

test("provider array projection preserves tuple positions and strict host decisions", async () => {
  expect(parameters(Report).properties).toMatchObject({ decisions: { minItems: 1 } });
  expect(JSON.stringify(parameters(Report))).not.toContain("prefixItems");
  const tuple = Schema.Tuple([Schema.String, Schema.Number]);
  expect(parameters(tuple).prefixItems).toHaveLength(2);
  const input = { batch: "B1", decisions: [], final: true };
  expect(await Effect.runPromise(Effect.result(decode(Report, input)))).toMatchObject({
    _tag: "Failure",
  });
});
const claim = "C1";
const read = () =>
  reply(
    call("read", { kind: "policy", claim }),
    call("read", { kind: "file", path: "mail.ts", claim }),
  );
const raw = (text: string) => text.replace(/^\d+(?::\d+)?\|/gmu, "");
const source = "\uFEFF//" + '"\\😀'.repeat(2700) + "\r\nexport const send=1";

function filePublication(events: ChecklistDoc[], refs: string[]) {
  const index = events.findIndex((d) => d.consultations?.some((q) => q.kind === "file"));
  const before = events[index - 1];
  const published = events[index];
  const q = published?.consultations?.find((item) => item.kind === "file");
  if (!before || !published || !q) throw Error("Missing file publication");
  expect(published.version).toBe(before.version + 1);
  expect(published.operations).toHaveLength(before.operations.length + 1);
  expect(published.operations.at(-1)?.reply.ids).toEqual(refs);
  expect(published.deliveries?.at(-1)?.consultations).toEqual([q.id]);
  expect(published.evidence.at(-1)?.consultation).toBe(q.id);
  return q.id;
}

test("one atomic file observation supports UTF-16 continuation, sealed citations and replay", async () => {
  using repo = fixture();
  repo.write("mail.ts", source);
  const events: ChecklistDoc[] = [];
  let outputs: string[] = [];
  const f = script((ctx) => {
    outputs = results(ctx);
    const [policy, first, last] = outputs.map((s) => JSON.parse(s));
    if (!first) return read();
    if (!last)
      return reply(call("read_tool_result", { handle: first.handle, cursor: first.cursor }));
    return reply(
      call("finish", { decide: [pass(claim, [...policy.refs, ...first.refs, ...last.refs])] }),
    );
  });
  const report = await check(repo.root, f.stream, options, events);
  expect(report.exit).toBe(0);
  const [, first, last] = outputs.map((s) => JSON.parse(s));
  expect(outputs.every((s) => Buffer.byteLength(s) <= 16384)).toBeTrue();
  expect(first.handle).toStartWith("T");
  expect(first.cursor).toBeString();
  expect(last.cursor).toBeNull();
  expect(last.location.column).toBe(first.location.endColumn);
  expect(raw(first.text) + raw(last.text)).toBe(source);
  const consultation = filePublication(events, first.refs);
  const doc = events.at(-1);
  expect(doc?.consultations?.filter((q) => q.kind === "file")).toHaveLength(1);
  verifyBytes(doc, raw(first.text));
  const digest = hashBytes(Buffer.from(outputs[2] ?? ""));
  expect(doc?.deliveries?.some((d) => d.text === digest)).toBeTrue();
  await scoped(function* () {
    const archive = yield* (yield* openHistory(repo.root)).read(report.run);
    expect(archive.links.find((l) => l.observation === first.refs[0])?.consultations).toEqual([
      consultation,
    ]);
    expect(new TextDecoder().decode(yield* archive.get(digest))).toBe(outputs[2] ?? "");
    expect(archive.links.find((l) => l.observation === last.refs[0])?.delivery).toBe(digest);
  });
  expect((await check(repo.root, f.stream)).replayedFrom).toBe(report.run);
});

test("a final page, corrupt handle, changed query or forged continuation grants no clearance", async () => {
  using repo = fixture();
  repo.write("mail.ts", source);
  let outputs: string[] = [];
  const f = script((ctx) => {
    outputs = results(ctx);
    const [policy, first, last] = outputs.map((s) => JSON.parse(s));
    if (!first) return read();
    const { handle, cursor } = first;
    if (!last)
      return reply(
        call("read_tool_result", { handle, cursor }),
        call("read_tool_result", { handle, cursor, search: "export" }),
        call("read_tool_result", { handle, cursor: cursor + "0" }),
        call("read_tool_result", { handle: handle + "0" }),
        call("read_tool_result", { handle, search: "absent" }),
        call("read_tool_result", { handle, search: "export" }),
      );
    if (outputs.length === 8)
      return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...last.refs])] }));
    return reply(
      call("finish", { decide: [pass(claim, [...policy.refs, ...first.refs, ...last.refs])] }),
    );
  });
  const report = await check(repo.root, f.stream);
  const pages = outputs.map((s) => JSON.parse(s));
  expect(pages[8].ok).toBeFalse();
  for (const bad of pages.slice(3, 6)) expect(bad).toMatchObject({ ok: false, refs: [] });
  expect(pages[6].refs).toEqual([]);
  expect(pages[7].text).toBe("2|export const send=1");
  expect(report.exit).toBe(0);
});

test("numbered labels never become quoted bytes", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  const f = script((ctx) => {
    const [policy, file, bad] = parsedResults(ctx);
    if (!file) return read();
    const citation = {
      ref: file.refs[0],
      startLine: 1,
      startColumn: 14,
      endLine: 1,
      endColumn: 18,
      quote: bad ? "send" : "1|send",
    };
    return reply(
      call("finish", { decide: [{ ...pass(claim, []), refs: [...policy.refs, citation] }] }),
    );
  });
  expect((await check(repo.root, f.stream, options, events)).exit).toBe(0);
  const doc = events.at(-1);
  expect(doc?.evidence.filter((e) => e.parent).map((e) => e.excerpt)).toEqual([
    hashBytes(Buffer.from("send")),
  ]);
});

import { batch } from "../../src/review/agents/worker-assignment.ts";
import * as delegates from "../../src/review/agents/worker-lifecycle.ts";
import { deliverDelegate, readToolResult } from "../../src/review/inspection/deliver-result.ts";

test("a delegate spill can be replayed and filtered without rerunning settlement", async () => {
  using repo = fixture();
  const reports = [
    { id: "D1", reason: '"🌒'.repeat(2700) },
    { id: "D2", reason: "last decision" },
  ];
  const actions = { acceptableDecisions: ["D2"], openProposals: ["V1"], unfinished: ["C3"] };
  const summary = { ...actions, batch: "B1", reports, proposals: [], expired: false };
  const mock = spyOn(delegates, "delegate").mockImplementation((c) =>
    Effect.gen(function* () {
      const before = c.doc;
      const oversized = { ...summary, reports: [{ id: "D".repeat(17000) }] };
      const failed = yield* Effect.result(deliverDelegate(c, oversized));
      expect(failed._tag).toBe("Failure");
      expect(c.doc).toBe(before);
      const first = yield* deliverDelegate(c, summary);
      const version = c.doc.version;
      expect(yield* deliverDelegate(c, summary)).toEqual(first);
      expect(c.doc.version).toBe(version);
      return first;
    }),
  );
  let responses: string[] = [];
  const f = script((ctx) => {
    responses = results(ctx);
    const [first, second] = responses.map((s) => JSON.parse(s));
    if (!first) return reply(call("delegate", { claims: [claim] }));
    if (!second)
      return reply(
        call("read_tool_result", { handle: first.handle, search: "last decision" }),
        call("read_tool_result", { handle: first.handle, cursor: first.cursor }),
      );
    if (responses.length === 3)
      return reply(call("read_tool_result", { handle: first.handle, cursor: first.cursor }));
    return fauxAssistantMessage("done");
  });
  try {
    await check(repo.root, f.stream);
    expect(mock).toHaveBeenCalledTimes(1);
    const [first, filtered, next, repeated] = responses.map((s) => JSON.parse(s));
    expect(first).toMatchObject(actions);
    expect(first.refs).toEqual(["D1", "D2"]);
    expect(filtered.text).toContain("last decision");
    expect(filtered.text).not.toContain("🌒");
    expect(next.text).toBe(repeated.text);
    expect(JSON.parse(first.text + next.text)).toEqual(summary);
  } finally {
    mock.mockRestore();
  }
});

test("result access rejects a foreign conversation, corrupt manifest and cancellation", async () => {
  using repo = fixture();
  repo.write("mail.ts", source);
  const failures: string[] = [];
  const mock = spyOn(delegates, "delegate").mockImplementation((c) =>
    Effect.gen(function* () {
      const handle = c.doc.deliveries?.find((d) => d.handle)?.handle;
      const store = { ...c.job.store, get: () => Effect.succeed(new Uint8Array(1)) };
      const altered = [
        { ...c, job: { ...c.job, store } },
        { ...c, batch: batch(c.job, c.doc, { effort: "low", claims: ["C1"] }, 55, 2) },
      ];
      for (const attempt of altered) {
        const result = yield* Effect.result(readToolResult(attempt, { handle }));
        if (result._tag === "Failure") failures.push(result.failure.message);
      }
      const cancelled = { ...c, context: { ...c.context, abortSignal: AbortSignal.abort() } };
      const result = yield* Effect.result(readToolResult(cancelled, { handle }));
      if (result._tag === "Failure") failures.push(result.failure.message);
      return { output: [{ type: "text" as const, text: "{}" }] };
    }),
  );
  const f = script((ctx) => {
    const outputs = results(ctx);
    if (!outputs.length) return read();
    if (outputs.length === 2) return reply(call("delegate", { claims: [claim] }));
    return fauxAssistantMessage("done");
  });
  try {
    await check(repo.root, f.stream);
    expect(failures).toEqual(["Damaged result", "Foreign or stale result", "Undeliverable page"]);
  } finally {
    mock.mockRestore();
  }
});

function verifyBytes(doc: ChecklistDoc | undefined, first: string) {
  const pages = doc?.evidence.filter((e) => e.kind === "file").map((e) => e.range);
  expect(pages?.[0]?.startByte).toBe(0);
  expect(pages?.[1]?.startByte).toBe(Buffer.byteLength(first));
  expect(pages?.[1]?.endByte).toBe(Buffer.byteLength(source));
}

import { objectBatch, loadResult } from "../../src/review/inspection/artifacts.ts";
import { problem } from "../../src/check/index.ts";
import type { Digest } from "../../src/snapshot/index.ts";

test("chunks and their manifest persist in one ordered batch and round-trip exactly", async () => {
  const objects = new Map<Digest, Uint8Array>();
  const writes: number[][] = [];
  const store = {
    put: () => problem("Unexpected single write"),
    putMany: (items: readonly Uint8Array[]) =>
      Effect.sync(() => {
        writes.push(items.map((item) => item.length));
        return items.map((item) => {
          const key = hashBytes(item);
          objects.set(key, item);
          return key;
        });
      }),
    get: (id: Digest) => Effect.succeed(objects.get(id) ?? new Uint8Array()),
  };
  const data = Buffer.alloc(131073, 7);
  data[65536] = 19;
  const batch = objectBatch();
  const id = batch.result(data);
  batch.text("excerpt");
  batch.text("page");
  await Effect.runPromise(batch.flush(store));
  expect(writes).toEqual([[65536, 65536, 1, objects.get(id)?.length ?? 0, 7, 4]]);
  expect(await Effect.runPromise(loadResult(store, id))).toEqual(data);
  objects.delete(hashBytes(data.subarray(65536, 131072)));
  expect((await Effect.runPromise(Effect.result(loadResult(store, id))))._tag).toBe("Failure");
});
