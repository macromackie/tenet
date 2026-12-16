import { test, expect } from "bun:test";
import { Effect } from "effect";
import { join } from "node:path";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import {
  createAssistantMessageEventStream,
  fauxAssistantMessage,
  fauxToolCall as call,
  fauxText,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { ask, scanArchive, reviewProviderLayer, type StreamFn } from "../../src/review/index.ts";
import { openHistory, rebuildHistory } from "../../src/storage/index.ts";
import { fixture, options, results, reply, script, check, direct, pass } from "./harness.ts";
import type { HistoryReader } from "../../src/check/index.ts";
import { coordinator, parallel, partial, tools } from "./challenge.ts";
import { run } from "./ask-fixture.ts";

function sealed(root: string) {
  const dir = join(root, ".tenet/v2/runs");
  return [...new Bun.Glob("**/*").scanSync({ cwd: dir, onlyFiles: true })]
    .sort()
    .map((path) => [path, Bun.SHA256.hash(readFileSync(join(dir, path)), "hex")]);
}
type Assignment = { batch: string; work: [{ claim: string }] };
function afterCompaction(ctx: TranscriptContext, assignment?: Assignment) {
  if (tools(ctx).includes("delegate")) return coordinator(ctx);
  if (!assignment) throw Error("unbound worker");
  const {
    batch,
    work: [{ claim }],
  } = assignment;
  const out = results(ctx).map((x) => JSON.parse(x));
  const policy = out.find((r) => r.location?.path?.endsWith("CONTRACT.md"));
  if (!policy) return reply(call("read", { kind: "policy", claim }));
  const file = out.find((r) => r.location?.path === "mail.ts");
  if (!file) return reply(call("read", { kind: "file", claim, path: "mail.ts" }));
  return reply(
    call("report", {
      batch,
      decisions: [pass(claim, [...policy.refs, ...file.refs])],
      final: true,
    }),
  );
}

function compacted() {
  let count = 0;
  let assignment: Assignment | undefined;
  const f = script((ctx) => afterCompaction(ctx, assignment));
  const stream: StreamFn = (model, ctx, opts) => {
    if (opts?.cacheRetention === "none")
      return script(() => fauxAssistantMessage("Previous observation archived.")).stream(
        model,
        ctx,
        opts,
      );
    if (tools(ctx).includes("delegate") || count++ > 1) return f.stream(model, ctx, opts);
    const body = ctx.messages.find((m) => m.role === "user")?.content;
    const text =
      typeof body === "string"
        ? body
        : body?.flatMap((b) => (b.type === "text" ? b.text : [])).join("");
    assignment = JSON.parse(String(text));
    if (!assignment) throw Error("Missing assignment");
    const { claim } = assignment.work[0];
    if (count === 1)
      return script(() => reply(call("read", { kind: "file", claim, path: "other.ts" }))).stream(
        model,
        ctx,
        opts,
      );
    const message = fauxAssistantMessage(
      [fauxText("x".repeat(84000)), call("read", { kind: "policy", claim })],
      { stopReason: "toolUse" },
    );
    message.usage = { ...message.usage, input: 119000, totalTokens: 119000 };
    message.provider = model.provider;
    message.model = model.id;
    const out = createAssistantMessageEventStream();
    out.push({ type: "done", reason: "toolUse", message });
    out.end(message);
    return out;
  };
  return stream;
}
test("uncited pre-compaction child output remains addressable through a reset fork after edits", async () => {
  using repo = fixture();
  const root = repo.root;
  writeFileSync(join(root, "other.ts"), "export const archivedMarker=7");
  const r = await check(root, compacted());
  expect(r.exit).toBe(0);
  expect(r.spend.compactions).toBeGreaterThan(0);
  await Effect.runPromise(Effect.scoped(rebuildHistory(root, r.run, scanArchive)));
  const before = sealed(root);
  writeFileSync(join(root, "other.ts"), "export const liveMarker=99");
  const observed: string[][] = [];
  const f = script((ctx) => {
    observed.push(tools(ctx));
    const [search, read] = results(ctx).map((s) => JSON.parse(s));
    if (!search) return reply(call("history_search", { run: r.run, term: "archivedMarker" }));
    const { entry, conversation } = search.items[0];
    if (!read) return reply(call("history_read", { run: r.run, conversation, entry }));
    return fauxAssistantMessage(
      read.text.includes("archivedMarker") && !read.text.includes("liveMarker")
        ? "Found [" + read.handle + "]"
        : "missing",
    );
  });
  const offline = await run(root, "mail#send", f.stream, null);
  expect(offline.exit).toBe(0);
  expect(f.state.callCount).toBe(0);
  const response = await run(root, r.run, f.stream, "What did the worker read?");
  expect(response.answer).toMatch(/R1 · worker W1 · entry \d+ · other.ts:1–1/u);
  expect(response.spend.requests).toBe(3);
  for (const names of observed)
    expect(names).toEqual(["history_list", "history_read", "history_search"]);
  const forged = script(() => fauxAssistantMessage("Forged [H42]"));
  expect((await run(root, "mail", forged.stream, "why?")).exit).toBe(2);
  expect(sealed(root)).toEqual(before);
}, 25000);

test("failed and interrupted answer forks release their own copy and preserve every original byte", async () => {
  using repo = fixture();
  const r = await check(repo.root, script(direct).stream);
  const before = sealed(repo.root);
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    let copy: string | null = null;
    const f = script(() => {
      if (cancel) controller.abort();
      return fauxAssistantMessage("unsupported claim [H900]");
    });
    const question = Effect.gen(function* () {
      const store = yield* openHistory(repo.root, scanArchive);
      const tracking: HistoryReader = {
        ...store,
        copy: (a) =>
          store.copy(a).pipe(
            Effect.tap((dir) =>
              Effect.sync(() => {
                copy = dir;
              }),
            ),
          ),
      };
      return yield* ask(tracking, r.run, "What happened?", options);
    }).pipe(Effect.scoped, Effect.provide(reviewProviderLayer({ stream: f.stream })));
    const exit = await Effect.runPromiseExit(question, { signal: controller.signal });
    expect(f.state.callCount).toBe(1);
    expect(copy).toBeString();
    expect(existsSync(String(copy))).toBeFalse();
    if (cancel) expect(exit._tag).toBe("Failure");
    else expect(exit).toMatchObject({ _tag: "Success", value: { exit: 2 } });
    expect(sealed(repo.root)).toEqual(before);
  }
}, 15000);

const invented = [
  "R99",
  "F77",
  "R1/F44",
  "entry 4321",
  "fake.ts",
  "**fake.ts**",
  "/invented.ts",
  "src/forged",
  "mail.ts:99",
  "mail.ts:1:999",
  "mail.ts:1-99",
  "question/only.ts",
  "@question/only",
  "mail.ts#L99",
  "mail.ts:L99",
  "E999",
  "W44",
  "[H3]",
];
test("finding answers cite the sealed record and actual reads, and reject invented references", async () => {
  using repo = fixture();
  const r = await check(repo.root, script(parallel).stream);
  const target = r.run + "/F1";
  const before = sealed(repo.root);
  const question = "Why question/only.ts and @question/only?";
  const askFinding = (text: string) =>
    run(repo.root, target, script(() => fauxAssistantMessage(text)).stream, question);
  const plain = await askFinding("The worker found a duplicate send.");
  expect(plain.exit).toBe(0);
  expect(
    plain.citations.some((c) => c.finding === "F1" && c.location?.path === "mail.ts"),
  ).toBeTrue();
  let expected = 0,
    prompt = "";
  const f = script((ctx) => {
    prompt ||= JSON.stringify(ctx.messages.filter((m) => m.role === "user"));
    const [list, read] = results(ctx).map((s) => JSON.parse(s));
    if (!list) return reply(call("history_list", { run: r.run, row: "mail" }));
    const { entry, conversation } = list.items.find(
      (i: { worker: string; artifact: string | null }) => i.worker === "W1" && !i.artifact,
    );
    expected = entry;
    if (!read) return reply(call("history_read", { run: r.run, entry, conversation }));
    return fauxAssistantMessage(
      target + " records two sends in mail.ts:1 (W1, entry " + entry + ").",
    );
  });
  const response = await run(repo.root, target, f.stream, "What happened?");
  expect(response.exit).toBe(0);
  expect(prompt).toContain(target);
  expect(prompt).toMatch(/E\d+ R1 W1 conversation \d+ entry \d+/u);
  expect(response.citations.some((c) => c.worker === "W1" && c.entry === expected)).toBeTrue();
  expect(
    (await askFinding(JSON.stringify({ answer: "A duplicate send.", citations: [target] }))).exit,
  ).toBe(0);
  expect(
    (await askFinding(JSON.stringify({ answer: "A duplicate send.", citations: ["mail.ts:1"] })))
      .exit,
  ).toBe(0);
  expect(
    (await askFinding(JSON.stringify({ answer: "A duplicate send.", citations: ["made-up"] })))
      .exit,
  ).toBe(2);
  for (const ref of invented) expect((await askFinding(target + " see " + ref)).exit, ref).toBe(2);
  expect(sealed(repo.root)).toEqual(before);
}, 30000);

test("a native finding can answer directly from its verified diagnostic without a worker entry", async () => {
  using repo = fixture();
  writeFileSync(
    join(repo.root, "tenet.toml"),
    'version=1\n[pack]\nuse=["typescript@1"]\n[policy]\nprofile="strict"',
  );
  writeFileSync(join(repo.root, "index.ts"), "const internal = 1;\nexport {};\n");
  const r = await check(repo.root, script(direct).stream, { ...options, authorized: false });
  const finding = r.findings.find((f) => f.clauses.includes("typescript@1#explicit-exports"));
  if (!finding) throw Error("Missing native diagnostic");
  const target = r.run + "/" + finding.id;
  const before = sealed(repo.root);
  const f = script((ctx) => {
    const [list, read] = results(ctx).map((s) => JSON.parse(s));
    if (!list)
      return reply(call("history_list", { run: r.run, row: "typescript@1#explicit-exports" }));
    const link = list.items.find((i: { kind: string }) => i.kind === "probe");
    if (!read) return reply(call("history_read", { run: r.run, receipt: link.receipt }));
    if (!read.items.some((d: { code: string }) => d.code === finding.code))
      return fauxAssistantMessage("Missing [H900]");
    return fauxAssistantMessage(
      "The entry point in index.ts has no named exports [" + read.handle + "].",
    );
  });
  const answer = await run(repo.root, target, f.stream, "What broke?");
  expect(answer.exit).toBe(0);
  expect(answer.spend.requests).toBe(3);
  expect(answer.citations).toContainEqual(
    expect.objectContaining({ finding: finding.id, entry: null, artifact: finding.confirmedBy[0] }),
  );
  expect(sealed(repo.root)).toEqual(before);
});

test("each claim in a shared worker batch lists only its own observations", async () => {
  using repo = fixture("\n## Cancellation {#cancel}\nStop on cancellation.");
  const r = await check(repo.root, script(partial).stream);
  expect(r.exit).toBe(0);
  await Effect.runPromise(Effect.scoped(rebuildHistory(repo.root, r.run, scanArchive)));
  const before = sealed(repo.root);
  const observations: string[][] = [];
  const f = script((ctx) => {
    const pages = results(ctx);
    if (!pages.length)
      return reply(...["C1", "C2"].map((claim) => call("history_list", { run: r.run, claim })));
    for (const page of pages) {
      const items: { observation?: string }[] = JSON.parse(page).items;
      observations.push(items.flatMap((item) => item.observation ?? []));
    }
    return fauxAssistantMessage("The worker read both policies.");
  });
  const answer = await run(repo.root, r.run, f.stream, "Which evidence was checked?");
  expect(answer.exit).toBe(0);
  expect(observations).toEqual(r.claims.map((c) => [...c.evidence]));
  expect(sealed(repo.root)).toEqual(before);
});
