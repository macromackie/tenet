import {
  reviewServices,
  parsedResults,
  check,
  fixture,
  direct,
  script,
  reply,
  results,
} from "./harness.ts";
import { scoped, commit } from "../fixture.ts";
import { test, expect } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import {
  createModels,
  fauxProvider,
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { createRegistry, defineExtension, type ToolRegistration } from "@earendil-works/pi-durable";
import { Coordinator, driver, type ReviewJob, type CheckError } from "../../src/check/index.ts";
import { silent } from "../../src/check/run/coordination.ts";
import { scanArchive } from "../../src/review/index.ts";
import { priorTools } from "../../src/review/history/prior.ts";
import { load } from "../../src/review/history/load-archive.ts";
import { links } from "../../src/review/journal/archive-links.ts";
import { claims } from "../../src/review/journal/handles.ts";
import { seed, snapshot } from "../../src/review/journal/pi-document.ts";
import { ctx, scopedHarness } from "../../src/review/journal/harness.ts";
import { durable } from "../../src/review/journal/review-errors.ts";
import { openHistory } from "../../src/storage/index.ts";

import { defaults } from "../../src/tools/index.ts";
import { parallel, worker, coordinator, tools } from "./challenge.ts";
import { run } from "./ask-fixture.ts";

const names = ["@exo/web", "apps/platform/package.json", "../../web/src/server/platform.ts"];
function finding(ctx: TranscriptContext): ReturnType<typeof parallel> {
  const message = parallel(ctx);
  return JSON.parse(
    JSON.stringify(message).replaceAll('"twice"', JSON.stringify(names.join(" and "))),
  );
}
test.concurrent("quoted packages and relative paths grant neither citation nor location authority", async () => {
  using repo = fixture();
  const r = await check(repo.root, script(finding).stream);
  const target = r.run + "/F1";
  const ask = (answer: string) =>
    run(
      repo.root,
      target,
      script(() => fauxAssistantMessage(answer)).stream,
      "What about @question/only?",
    );
  const positive = await ask(
    "The record mentions " + names.map((n) => "`" + n + "`").join(", ") + ".",
  );
  expect(positive.exit).toBe(0);
  expect(positive.citations.some((c) => names.includes(c.location?.path ?? ""))).toBeFalse();
  for (const name of names) expect(positive.record).toContain(name);
  const worker = positive.citations.find((c) => c.worker === "W1");
  if (!worker) throw Error("Missing original worker");
  const other = positive.citations.find((c) => c.worker === "W2" && c.entry !== worker.entry);
  if (!other) throw Error("Missing verification worker");
  const rejected = [
    ...names.flatMap((name) => [
      name + ":1",
      JSON.stringify({ answer: "Quoted.", citations: [name] }),
    ]),
    "@exo/web-old",
    "platform/package.json",
    "web/src/server/platform.ts",
    "@question/only",
    "W1, entry " + other.entry,
    "entry " + other.entry + " from W1",
  ];
  const answers = await Promise.all(rejected.map((answer) => ask(answer)));
  for (const [i, result] of answers.entries()) expect(result.exit, rejected[i]).toBe(2);
});

test.concurrent("a result requires its original task, call, conversation, run and delivered text", async () => {
  using repo = fixture();
  const r = await check(repo.root);
  await scoped(function* () {
    const store = yield* openHistory(repo.root, scanArchive);
    const archive = yield* store.read(r.run);
    const h = yield* load(archive);
    const d = h.doc.deliveries?.find((d) => d.refs.length);
    if (!d) throw Error("No delivered page");
    const rows = [...h.index.values()];
    const linked = (page: typeof d) =>
      links({ doc: { ...h.doc, deliveries: [page] }, records: rows, saved: {} }).filter(
        (l) => l.observation,
      );
    expect(linked(d)).toHaveLength(d.refs.length);
    for (const change of [
      { task: 0 },
      { call: "foreign" },
      { conversation: 0 },
      { run: "R100" },
      { text: r.head },
    ])
      expect(linked({ ...d, ...change })).toHaveLength(0);
    expect((yield* Effect.result(load({ ...archive, links: [] })))._tag).toBe("Failure");
    expect((yield* Effect.result(load({ ...archive, missing: ["expired"] })))._tag).toBe("Failure");
  });
});

const exercise = Effect.fnUntraced(function* (job: ReviewJob, list: ToolRegistration[]) {
  const pi = fauxProvider({});
  const models = createModels();
  models.setProvider(pi.provider);
  const registry = createRegistry();
  const extension = defineExtension({ name: "history", tools: list });
  registry.install(extension);
  const model = { provider: pi.provider.id, modelId: pi.models[0].id };
  const agent = {
    extensions: [extension],
    tools: list,
    modelTools: list,
    cwd: null,
    model,
    maxTurns: 3,
  };
  let answers: string[] = [];
  pi.setResponses([
    reply(
      call("history_search", { run: "R1", term: "send" }),
      call("history_list", { run: "R99" }),
    ),
    (context) => {
      answers = results(context);
      return fauxAssistantMessage("done");
    },
  ]);
  yield* scopedHarness(null, { models, registry }, (h) =>
    Effect.gen(function* () {
      yield* seed(h, job);
      yield* durable(async () => {
        const root = await h.root(ctx, { agent });
        await root.submit({ type: "input", content: "inspect" }, ctx);
        await h.waitForIdle(ctx);
      });
      const doc = yield* snapshot(h);
      expect(doc.consultations?.map((q) => q.history?.run)).toEqual(["R1"]);
      expect(doc.evidence).toHaveLength(0);
    }),
  );
  expect(answers.some((s) => s.includes("delivered excerpt"))).toBeTrue();
  expect(answers.some((s) => s.includes("outside verified history"))).toBeTrue();
});

function inspectJob(
  root: string,
  fresh: boolean,
  observe: (job: ReviewJob) => Effect.Effect<void, CheckError, Scope.Scope>,
  scope: "changed" | "all" = "all",
  step: Parameters<typeof script>[0] = direct,
) {
  const stream = script(step).stream;
  const env = Layer.merge(reviewServices(root, stream), silent);
  return Effect.runPromise(
    Effect.gen(function* () {
      const coordinator = yield* Coordinator;
      const open = Effect.fnUntraced(function* (job: ReviewJob) {
        yield* observe(job);
        return yield* coordinator.open(job);
      });
      return yield* driver({ root, scope, base: null, fresh, limits: defaults }).pipe(
        Effect.provideService(Coordinator, { ...coordinator, open }),
      );
    }).pipe(Effect.provide(env)),
  );
}

test.concurrent("coordinator history follows a pinned original and is absent from fresh checks", async () => {
  using repo = fixture();
  await check(repo.root);
  await check(repo.root);
  repo.write("mail.ts", "// reminder\nexport const send=1");
  const r = await inspectJob(repo.root, false, (job) =>
    Effect.gen(function* () {
      const reads: string[] = [];
      const tracked = {
        ...job,
        store: {
          ...job.store,
          read(run: string) {
            reads.push(run);
            return job.store.read(run);
          },
        },
      };
      const list = yield* priorTools(tracked);
      expect(reads).toEqual([]);
      yield* exercise(tracked, list);
      expect(reads.filter((run) => run === job.lease.previous)).toHaveLength(1);
      if (!job.previous) throw Error("Missing previous archive");
      const expired = { ...job.previous, missing: ["expired"] };
      expect(yield* priorTools({ ...job, previous: expired })).toHaveLength(0);
    }),
  );
  expect(r.exit).toBe(0);
  const cold = await inspectJob(repo.root, true, (job) =>
    Effect.gen(function* () {
      expect(job.previous).toBeNull();
      expect(yield* priorTools(job)).toHaveLength(0);
    }),
  );
  expect(cold.exit).toBe(r.exit);
});

test.concurrent("overlap hints preserve C handles and separate unrelated investigations", async () => {
  using repo = fixture("\n## Delivery {#other}\nNo retries.");
  repo.write(
    ".contracts/billing/CONTRACT.md",
    '---\nid: billing\nkind: machine\nowner: team\ngoverns: ["price.ts"]\n---\n## Prices {#cost}\nPositive.',
  );
  repo.write("price.ts", "export const price=2");
  await inspectJob(repo.root, true, (job) => {
    const open = claims(job, job.initial);
    const mail = open.filter((c) => c.rule.row === "mail");
    expect(mail).toHaveLength(2);
    expect(mail[0]?.overlap).toStartWith(mail[1]?.id + " ");
    expect(open.find((c) => c.rule.row === "billing")?.overlap).toBeUndefined();
    return Effect.void;
  });
});

test.concurrent("a comment gets an evidenced scoped pass and a behavior edit gets a fresh challenge", async () => {
  using repo = fixture();
  commit(repo.root);
  const assignments = new Set<string>();
  const runScope = (scope: "changed" | "all", fresh: boolean) =>
    inspectJob(
      repo.root,
      fresh,
      () => Effect.void,
      scope,
      (ctx) => {
        if (tools(ctx).includes("delegate")) return coordinator(ctx);
        const body = ctx.messages.find((m) => m.role === "user")?.content;
        const text =
          typeof body === "string"
            ? body
            : body?.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        assignments.add(JSON.parse(String(text)).scope);
        return worker(ctx, "source");
      },
    );
  repo.write("mail.ts", "export const send=1 // no retries");
  const comment = await runScope("changed", true);
  expect(comment.counts.pass).toBe(1);
  expect(comment.counts.unaffected).toBe(0);
  expect(assignments).toEqual(new Set(["changed"]));
  repo.write("mail.ts", "export const send=0");
  const behavior = await runScope("changed", false);
  expect(behavior.exit).toBe(1);
  expect(behavior.findings[0]?.observed).toBe("twice");
  expect((await runScope("changed", true)).exit).toBe(behavior.exit);
  expect((await runScope("all", true)).exit).toBe(behavior.exit);
  expect(assignments).toEqual(new Set(["changed", "all"]));
}, 30000);

test.concurrent("a search hit beyond the delivered preview grants an artifact citation only", async () => {
  using repo = fixture();
  repo.write("mail.ts", "//" + "x".repeat(14000) + "archiveTail");
  const r = await check(repo.root);
  const response = script((ctx) => {
    const [search, read] = parsedResults(ctx);
    if (!search) return reply(call("history_search", { run: r.run, term: "archiveTail" }));
    const hit = search.items[0];
    if (hit?.source !== "available artifact" || hit.location)
      return fauxAssistantMessage("wrong source");
    const { conversation, entry, available } = hit;
    if (!read)
      return reply(
        call("history_read", {
          run: r.run,
          conversation,
          entry,
          artifact: available[0],
          cursor: 10000,
        }),
      );
    return fauxAssistantMessage(
      read.source === "available artifact" && read.text.includes("archiveTail")
        ? "Available [H1]"
        : "missing",
    );
  });
  const answer = await run(repo.root, r.run, response.stream, "What was available?");
  expect(answer.answer).toStartWith("Available ");
  expect(answer.citations).toHaveLength(1);
  expect(answer.citations[0]).toMatchObject({ worker: null, entry: null, location: null });
});
