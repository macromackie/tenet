import { Search } from "../../src/review/journal/protocol.ts";
import { parsedResults, check, fixture, pass, options, reply, results, script } from "./harness.ts";
import { test, expect, spyOn } from "bun:test";
import { join } from "node:path";
import { unlinkSync, writeFileSync } from "node:fs";
import { Effect } from "effect";
import { fauxToolCall as call, fauxAssistantMessage } from "@earendil-works/pi-ai";
import { SearchSpec, decode, type ChecklistDoc } from "../../src/check/index.ts";
import { matcher } from "../../src/check/evidence/search.ts";

const claim = "C1",
  side = "head";
const regex = (term: string) => matcher({ mode: "regex", side, term });

test.concurrent("bounded regex rejects executable syntax and advances past empty scalar matches", async () => {
  for (const term of ["(a+)+$", "(?=a)", "a|b", "[", "a**", "\\1", "a".repeat(257)])
    expect((await Effect.runPromise(Effect.result(regex(term))))._tag).toBe("Failure");
  const anchored = await Effect.runPromise(regex("^send$"));
  expect([...anchored("x\r\nsend\r\n")]).toEqual([{ start: 3, end: 7 }]);
  const find = await Effect.runPromise(regex("a*"));
  expect([...find("😀aa")]).toEqual([
    { start: 0, end: 0 },
    { start: 2, end: 4 },
    { start: 4, end: 4 },
  ]);
  expect(
    (await Effect.runPromise(Effect.result(decode(SearchSpec, { side, term: "a", context: 6 }))))
      ._tag,
  ).toBe("Failure");
});

test.concurrent("frozen regex proof binds the actual hit, with independently bounded context", async () => {
  using repo = fixture();
  repo.write(
    "mail.ts",
    "// omitted\r\n// before\r\n/*😀*/ const send42=1\r\n// after\r\n// omitted",
  );
  let pages: string[] = [];
  const events: ChecklistDoc[] = [];
  const f = script((ctx) => {
    pages = results(ctx);
    const [policy, match] = pages.map((s) => JSON.parse(s));
    if (!match)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("search", {
          claim,
          side,
          mode: "regex",
          term: "send[0-9]+",
          glob: "*.ts",
          context: 1,
        }),
        call("search", { claim, side, mode: "regex", term: "^", scope: "mail.ts" }),
        call("search", { claim, side, mode: "glob", term: "**/*.ts" }),
        call("search", { claim, side, term: "send[0-9]+" }),
      );
    return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...match.refs])] }));
  });
  const report = await check(repo.root, f.stream, options, events);
  expect(report.exit).toBe(0);
  const [, hit, empty, paths, literal] = pages.map((s) => JSON.parse(s));
  expect(hit.items[0].text).toBe("2|// before\r\n3|/*😀*/ const send42=1\r\n4|// after\r");
  expect(hit.items[0].match).toMatchObject({ line: 3, column: 14, endColumn: 20 });
  expect(paths.items).toEqual([{ path: "mail.ts" }]);
  expect(literal.items).toEqual([]);
  for (const page of [empty, paths, literal]) expect(page.refs).toEqual([]);
  expect(events.at(-1)?.consultations?.filter((q) => q.kind === "search")).toHaveLength(4);
});

test.concurrent("unreturned glob members invalidate on addition, hidden edits and deletion with fresh parity", async () => {
  using repo = fixture();
  const f = script((ctx) => {
    const [policy, file] = parsedResults(ctx);
    if (!file)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("read", { claim, kind: "file", path: "mail.ts" }),
        call("search", { claim, side, glob: "*.txt", term: "retry" }),
      );
    return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...file.refs])] }));
  });
  const run = (fresh = false) => check(repo.root, f.stream, options, [], fresh);
  expect((await run()).exit).toBe(0);
  const path = join(repo.root, "hidden.txt");
  for (const value of ["never", "changed", null]) {
    if (value === null) unlinkSync(path);
    else writeFileSync(path, value);
    const warm = await run();
    expect(warm.counts.pass).toBe(1);
    expect(warm.exit).toBe((await run(true)).exit);
  }
  repo.write("unrelated.md", "retry");
  expect((await run()).counts.unchanged).toBe(1);
}, 30000);

import * as delegates from "../../src/review/agents/worker-lifecycle.ts";
import { indexedFile, search } from "../../src/review/inspection/search-index.ts";

test("concurrent queries and subsequent pages share one frozen scan", async () => {
  using repo = fixture();
  const text = '// 😀\r\nexport const send=1\r\nconst password="send-secret"';
  repo.write("mail.ts", text);
  let reads = 0;
  const mock = spyOn(delegates, "delegate").mockImplementation((c) =>
    Effect.gen(function* () {
      const { project } = c.job;
      const { snapshot } = project.head;
      const counted = {
        ...snapshot,
        bytes: (hash: typeof snapshot.id) => {
          reads++;
          return snapshot.bytes(hash);
        },
      };
      const job = {
        ...c.job,
        project: { ...project, head: { ...project.head, snapshot: counted } },
      };
      const request = search(job, { side, term: "send", scope: "mail.ts" });
      yield* Effect.all([request, request], { concurrency: 2 });
      const warm = yield* request;
      const source = yield* indexedFile(job, counted, "mail.ts");
      expect(source?.unsafe.has(3)).toBeTrue();
      expect(warm.ranges.map((r) => r.text)).toEqual(["export const send=1\r"]);
      expect(warm.gaps).toEqual(["Withheld match in mail.ts"]);
      expect(warm).toEqual(yield* search(c.job, { side, term: "send", scope: "mail.ts" }));
      yield* search(job, { side, term: "export", scope: "mail.ts" });
      return { output: [{ type: "text" as const, text: "{}" }] };
    }),
  );
  const f = script((ctx) =>
    results(ctx).length
      ? fauxAssistantMessage("done")
      : reply(call("delegate", { claims: [claim] })),
  );
  try {
    await check(repo.root, f.stream);
    expect(reads).toBe(1);
  } finally {
    mock.mockRestore();
  }
});

test("literal alternatives share a verified search and reject mixed modes or inputs", async () => {
  using repo = fixture();
  repo.write("mail.ts", "// a|b\nexport const send=1");
  const terms: [string, string] = ["send", "a|b"];
  const find = await Effect.runPromise(matcher({ side, terms }));
  expect([...find("a|b send")]).toEqual([
    { start: 0, end: 3 },
    { start: 4, end: 8 },
  ]);
  const events: ChecklistDoc[] = [];
  const f = script((ctx) => {
    const [policy, hits] = parsedResults(ctx);
    if (!hits)
      return reply(
        call("read", { claim, kind: "policy" }),
        call("search", { claim, side, terms, scope: "mail.ts" }),
      );
    return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...hits.refs])] }));
  });
  const run = await check(repo.root, f.stream, options, events);
  expect(run.exit).toBe(0);
  const matches = events.at(-1)?.evidence.filter((e) => e.kind === "search");
  expect(matches?.map((e) => e.search?.match?.line)).toEqual([1, 2]);
  expect(new Set(matches?.map((e) => e.consultation)).size).toBe(1);
  for (const invalid of [
    {},
    { terms: [] },
    { terms, term: "send" },
    { terms, mode: "regex" },
    { terms, mode: "glob" },
  ])
    expect(
      (await Effect.runPromise(Effect.result(decode(Search, { claim, side, ...invalid }))))._tag,
    ).toBe("Failure");
});
