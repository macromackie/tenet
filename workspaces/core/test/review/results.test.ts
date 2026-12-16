import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { fauxToolCall as call } from "@earendil-works/pi-ai";
import { check, fixture, options, pass, reply, results, script } from "./harness.ts";
import { type ChecklistDoc, decode } from "../../src/check/index.ts";
import { parameters } from "../../src/review/declarations.ts";
import { Report } from "../../src/review/protocol.ts";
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

test("a spill preserves escaped source, UTF-16 continuation and sealed model bytes", async () => {
  using repo = fixture();
  writeFileSync(join(repo.root, "mail.ts"), source);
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
  const doc = events.at(-1);
  expect(doc?.consultations?.filter((q) => q.kind === "file")).toHaveLength(1);
  verifyBytes(doc, raw(first.text));
  const digest = hashBytes(Buffer.from(outputs[2] ?? ""));
  expect(doc?.deliveries?.some((d) => d.text === digest)).toBeTrue();
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const archive = yield* (yield* openHistory(repo.root)).read(report.run);
        expect(new TextDecoder().decode(yield* archive.get(digest))).toBe(outputs[2] ?? "");
        expect(archive.links.find((l) => l.observation === last.refs[0])?.delivery).toBe(digest);
      }),
    ),
  );
  expect((await check(repo.root, f.stream)).replayedFrom).toBe(report.run);
});

test("a final page, corrupt handle, changed query or forged continuation grants no clearance", async () => {
  using repo = fixture();
  writeFileSync(join(repo.root, "mail.ts"), source);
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
    const [policy, file, bad] = results(ctx).map((s) => JSON.parse(s));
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

import { batch } from "../../src/review/challenge.ts";
import { spyOn } from "bun:test";
import * as delegates from "../../src/review/delegate.ts";
import { deliverDelegate, readToolResult } from "../../src/review/delivery.ts";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";

test("a delegate spill can be replayed and filtered without rerunning settlement", async () => {
  using repo = fixture();
  const reports = [
    { id: "D1", reason: '"🌒'.repeat(2700) },
    { id: "D2", reason: "last decision" },
  ];
  const summary = { batch: "B1", reports, proposals: [], expired: false };
  const mock = spyOn(delegates, "delegate").mockImplementation((c) => deliverDelegate(c, summary));
  let responses: string[] = [];
  const f = script((ctx) => {
    responses = results(ctx);
    const [first, second] = responses.map((s) => JSON.parse(s));
    if (!first) return reply(call("delegate", { role: "reviewer", claims: [claim] }));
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
  writeFileSync(join(repo.root, "mail.ts"), source);
  const failures: string[] = [];
  const mock = spyOn(delegates, "delegate").mockImplementation((c) =>
    Effect.gen(function* () {
      const handle = c.doc.deliveries?.find((d) => d.handle)?.handle;
      const store = { ...c.job.store, get: () => Effect.succeed(new Uint8Array(1)) };
      const altered = [
        { ...c, job: { ...c.job, store } },
        { ...c, batch: batch(c.job, c.doc, { role: "reviewer", claims: ["C1"] }, 55, 2) },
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
    if (outputs.length === 2) return reply(call("delegate", { role: "reviewer", claims: [claim] }));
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
