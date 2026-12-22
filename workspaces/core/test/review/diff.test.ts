import { bytes } from "../../src/check/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { openHistory } from "../../src/storage/index.ts";
import { loadResult } from "../../src/review/inspection/artifacts.ts";
import { envelope } from "../../src/review/journal/protocol.ts";
import { cut } from "../../src/review/journal/ranges.ts";
import { redact } from "../../src/review/journal/review-errors.ts";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import { commit, scoped } from "../fixture.ts";
import { check, fixture, options, parsedResults, results, pass, reply, script } from "./harness.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";

function review(ctx: TranscriptContext, path?: string, from = "base") {
  const [policy, file, diff] = parsedResults(ctx);
  const claim = "C1";
  if (!policy)
    return reply(
      call("read", { claim, kind: "policy" }),
      call("read", { claim, kind: "file", path: "mail.ts" }),
      call("read", { claim, kind: "diff", from, ...(path ? { path } : {}) }),
    );
  if (!diff.complete) throw Error("diff failed");
  return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...file.refs])] }));
}

test.concurrent("a previous comparison stays pinned to the consulted run across replay and unrelated edits", async () => {
  using repo = fixture();
  const path = "other.ts";
  repo.write(path, "export const value=1;");
  commit(repo.root);
  await check(repo.root);
  repo.write(path, "export const value=2;");
  repo.write("mail.ts", "export function send(){return 2}");
  const run = () =>
    check(
      repo.root,
      script((ctx) => review(ctx, path, "previous")).stream,
      options,
      [],
      false,
      "changed",
    );
  const first = await run();
  expect(first.exit).toBe(0);
  expect((await run()).replayedFrom).toBe(first.run);
  repo.write("notes.md", "unrelated");
  expect((await run()).counts.unchanged).toBe(1);
  repo.write(path, "export const value=3;");
  expect((await run()).spend.requests).toBeGreaterThan(0);
}, 20000);
test.concurrent("a rename keeps its broad comparison dependency", async () => {
  using repo = fixture();
  repo.write("old.ts", "export const value=3;");
  commit(repo.root);
  renameSync(join(repo.root, "old.ts"), join(repo.root, "new.ts"));
  repo.write("mail.ts", "export const send=2;");
  const events: ChecklistDoc[] = [];
  const run = () =>
    check(
      repo.root,
      script((ctx) => review(ctx, "new.ts")).stream,
      options,
      events,
      false,
      "changed",
    );
  expect((await run()).exit).toBe(0);
  const query = events.at(-1)?.consultations?.find((q) => q.kind === "diff");
  expect(query).toBeDefined();
  expect(query?.diff).toBeUndefined();
  repo.write("notes.md", "unrelated");
  expect((await run()).spend.requests).toBeGreaterThan(0);
}, 20000);
for (const path of ["worker,prep.ts", undefined]) {
  test.concurrent(
    "only exact path diffs survive unrelated edits and both reopen on transitive edits: " +
      (path ?? "listing"),
    async () => {
      using repo = fixture();
      repo.write("input.ts", "export const value=1;");
      repo.write("bridge.ts", 'export {value} from "./input";');
      repo.write("worker,prep.ts", "export const helper=1;");
      commit(repo.root);
      repo.write("mail.ts", 'export {value as send} from "./bridge";');
      repo.write("worker,prep.ts", "export const helper=2;");
      const events: ChecklistDoc[] = [];
      const run = (fresh = false) =>
        check(
          repo.root,
          script((ctx) => review(ctx, path)).stream,
          options,
          events,
          fresh,
          "changed",
        );
      const first = await run();
      expect(first.exit).toBe(0);
      const query = events.at(-1)?.consultations?.find((q) => q.kind === "diff");
      expect(query?.path).toBe(path);
      if (path)
        expect(query?.diff).toMatchObject({
          from: "base",
          change: { kind: "edit" },
          hunks: expect.any(String),
        });
      repo.write("notes.md", "unrelated");
      const warm = await run();
      expect(warm.counts.unchanged).toBe(path ? 1 : 0);
      expect(warm.spend.requests === 0).toBe(!!path);
      repo.write("input.ts", "export const value=2;");
      const changed = await run();
      expect(changed.counts.unchanged).toBe(0);
      expect(changed.spend.requests).toBeGreaterThan(0);
      const cold = await run(true);
      expect([changed.exit, changed.findings, changed.gaps]).toEqual([
        cold.exit,
        cold.findings,
        cold.gaps,
      ]);
      repo.write("worker,prep.ts", "export const helper=3;");
      expect((await run()).spend.requests).toBeGreaterThan(0);
    },
    20000,
  );
}

function expectedDiff(texts: string[]) {
  const items = texts.map((text, index) => ({
    op: "+",
    old: null,
    new: index + 1,
    text,
    eol: "lf",
  }));
  const raw = JSON.stringify({ claim: "C1", items });
  const safe = redact(raw);
  const data = JSON.parse(safe);
  const gaps = raw === safe ? [] : ["Sensitive fields withheld"];
  const encoded = bytes(data);
  const text = new TextDecoder().decode(encoded);
  const next = cut(text, 0, 12000);
  return { items, data, gaps, text: text.slice(0, next), next, size: encoded.length };
}

test.concurrent("a diff seals the entire redacted result and delivers the exact first page", async () => {
  using repo = fixture();
  const path = "large.txt";
  const lines = Array.from(Array(2400).keys(), (i) => "row " + i + " 😀");
  lines[3] = 'password="first-secret"';
  lines[2300] = 'token="last-secret"';
  repo.write(path, lines.join("\n") + "\n");
  const events: ChecklistDoc[] = [];
  let delivered = "";
  const f = script((ctx) => {
    const [policy, file, diff] = parsedResults(ctx);
    if (!diff) return review(ctx, path);
    delivered = results(ctx)[2] ?? "";
    return reply(call("finish", { decide: [pass("C1", [...policy.refs, ...file.refs])] }));
  });
  const report = await check(repo.root, f.stream, options, events);
  const q = events.at(-1)?.consultations?.find((item) => item.kind === "diff");
  if (!q) throw Error("No diff consultation");
  const { items, data, gaps, text, next, size } = expectedDiff(lines);
  expect(q.diff?.hunks).toBe(fingerprint(items));
  const handle = "T" + q.id.slice(3);
  const cursor = next + "." + fingerprint(["cursor/1", q.id, null, next]).slice(3);
  const first = {
    text,
    format: "json",
    handle,
    size,
    cursor,
    next,
    gaps,
    complete: false,
    truncated: true,
  };
  expect(delivered).toBe(envelope(first, []));
  expect(delivered).not.toContain("first-secret");
  await scoped(function* () {
    const archive = yield* (yield* openHistory(repo.root)).read(report.run);
    const stored = yield* loadResult(archive, q.artifact);
    expect(Buffer.from(stored).equals(bytes({ data, gaps, ranges: [] }))).toBeTrue();
    expect(Buffer.from(stored).includes("last-secret")).toBeFalse();
  });
}, 20000);
