import { test, expect } from "bun:test";
import { Effect, Layer } from "effect";
import { join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  createModels,
  fauxProvider,
  fauxAssistantMessage,
  fauxToolCall as call,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { createRegistry, defineExtension, type ToolRegistration } from "@earendil-works/pi-durable";
import { Coordinator, driver, silent, type ReviewJob } from "../../src/check/index.ts";
import { reviewLayer, reviewProviderLayer, scanArchive } from "../../src/review/index.ts";
import { priorTools } from "../../src/review/prior.ts";
import { load } from "../../src/review/history.ts";
import { links } from "../../src/review/archive-links.ts";
import { claims } from "../../src/review/handles.ts";
import { seed, snapshot } from "../../src/review/document.ts";
import { ctx, scopedHarness } from "../../src/review/harness.ts";
import { durable } from "../../src/review/errors.ts";
import { openHistory, storageLayer } from "../../src/storage/index.ts";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { ProbeLive, defaults } from "../../src/tools/index.ts";
import { check, fixture, direct, options, script, reply, results } from "./harness.ts";
import { parallel, worker, coordinator, tools } from "./challenge.ts";
import { run } from "./ask-fixture.ts";

const names = ["@exo/web", "apps/platform/package.json", "../../web/src/server/platform.ts"];
function finding(ctx: TranscriptContext): ReturnType<typeof parallel> {
  const message = parallel(ctx);
  return JSON.parse(
    JSON.stringify(message).replaceAll('"twice"', JSON.stringify(names.join(" and "))),
  );
}
test("quoted packages and relative paths grant neither citation nor location authority", async () => {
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
  for (const name of names) {
    expect(positive.record).toContain(name);
    expect((await ask(name + ":1")).exit).toBe(2);
    expect((await ask(JSON.stringify({ answer: "Quoted.", citations: [name] }))).exit).toBe(2);
  }
  for (const bad of [
    "@exo/web-old",
    "platform/package.json",
    "web/src/server/platform.ts",
    "@question/only",
  ])
    expect((await ask(bad)).exit, bad).toBe(2);
  const worker = positive.citations.find((c) => c.worker === "W1");
  if (!worker) throw Error("Missing original worker");
  const other = positive.citations.find((c) => c.worker === "W2" && c.entry !== worker.entry);
  if (!other) throw Error("Missing challenger");
  expect((await ask("W1, entry " + other.entry)).exit).toBe(2);
  expect((await ask("entry " + other.entry + " from W1")).exit).toBe(2);
});

test("a result requires its original task, call, conversation, run and delivered text", async () => {
  using repo = fixture();
  const r = await check(repo.root, script(direct).stream);
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* openHistory(repo.root, scanArchive);
        const archive = yield* store.read(r.run);
        const h = yield* load(archive);
        const d = h.doc.deliveries?.find((d) => d.refs.length);
        if (!d) throw Error("No delivered page");
        const rows = [...h.index.values()];
        const linked = (page: typeof d) =>
          links({ ...h.doc, deliveries: [page] }, rows, {}).filter((l) => l.observation);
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
        expect((yield* Effect.result(load({ ...archive, missing: ["expired"] })))._tag).toBe(
          "Failure",
        );
      }),
    ),
  );
});

const exercise = Effect.fnUntraced(function* (job: ReviewJob, list: ToolRegistration[]) {
  const pi = fauxProvider({ tokensPerSecond: 1000000 });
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
  observe: (job: ReviewJob, list: ToolRegistration[]) => ReturnType<typeof exercise>,
  scope: "changed" | "all" = "all",
  step: Parameters<typeof script>[0] = direct,
) {
  const stream = script(step).stream;
  const env = Layer.mergeAll(
    ProbeLive.pipe(Layer.provide(SandboxLive)),
    storageLayer(root, scanArchive),
    silent,
    reviewLayer(options).pipe(Layer.provide(reviewProviderLayer({ stream }))),
  );
  return Effect.runPromise(
    Effect.gen(function* () {
      const coordinator = yield* Coordinator;
      const open = Effect.fnUntraced(function* (job: ReviewJob) {
        yield* observe(job, yield* priorTools(job));
        return yield* coordinator.open(job);
      });
      return yield* driver({ root, scope, base: null, fresh, limits: defaults }).pipe(
        Effect.provideService(Coordinator, { ...coordinator, open }),
      );
    }).pipe(Effect.provide(env)),
  );
}

test("coordinator history follows a pinned original and is absent from fresh checks", async () => {
  using repo = fixture();
  await check(repo.root, script(direct).stream);
  await check(repo.root, script(direct).stream);
  writeFileSync(join(repo.root, "mail.ts"), "// reminder\nexport const send=1");
  const r = await inspectJob(repo.root, false, exercise);
  expect(r.exit).toBe(0);
  const cold = await inspectJob(repo.root, true, (job, list) => {
    expect(job.previous).toBeNull();
    expect(list).toHaveLength(0);
    return Effect.void;
  });
  expect(cold.exit).toBe(r.exit);
});

test("overlap hints preserve C handles and separate unrelated investigations", async () => {
  using repo = fixture("\n## Delivery {#other}\nNo retries.");
  mkdirSync(join(repo.root, ".contracts/billing"));
  writeFileSync(
    join(repo.root, ".contracts/billing/CONTRACT.md"),
    '---\nid: billing\nkind: machine\nowner: team\ngoverns: ["price.ts"]\n---\n## Prices {#cost}\nPositive.',
  );
  writeFileSync(join(repo.root, "price.ts"), "export const price=2");
  await inspectJob(repo.root, true, (job) => {
    const open = claims(job, job.initial);
    const mail = open.filter((c) => c.rule.row === "mail");
    expect(mail).toHaveLength(2);
    expect(mail[0]?.overlap).toStartWith(mail[1]?.id + " ");
    expect(open.find((c) => c.rule.row === "billing")?.overlap).toBeUndefined();
    return Effect.void;
  });
});

function baseline(root: string) {
  for (const args of [
    ["init", "-q"],
    ["add", "."],
    ["commit", "--no-gpg-sign", "-qm", "base"],
  ]) {
    const git = Bun.spawnSync(
      [
        "git",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      { cwd: root },
    );
    expect(git.exitCode, git.stderr.toString()).toBe(0);
  }
}
test("a comment gets an evidenced scoped pass and a behavior edit gets a fresh challenge", async () => {
  using repo = fixture();
  baseline(repo.root);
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
  const file = join(repo.root, "mail.ts");
  writeFileSync(file, "export const send=1 // no retries");
  const comment = await runScope("changed", true);
  expect(comment.counts.pass).toBe(1);
  expect(comment.counts.unaffected).toBe(0);
  expect(assignments).toEqual(new Set(["changed"]));
  writeFileSync(file, "export const send=0");
  const behavior = await runScope("changed", false);
  expect(behavior.exit).toBe(1);
  expect(behavior.findings[0]?.observed).toBe("twice");
  expect((await runScope("changed", true)).exit).toBe(behavior.exit);
  expect((await runScope("all", true)).exit).toBe(behavior.exit);
  expect(assignments).toEqual(new Set(["changed", "all"]));
}, 30000);

test("a search hit beyond the delivered preview grants an artifact citation only", async () => {
  using repo = fixture();
  writeFileSync(join(repo.root, "mail.ts"), "//" + "x".repeat(14000) + "archiveTail");
  const r = await check(repo.root, script(direct).stream);
  const response = script((ctx) => {
    const [search, read] = results(ctx).map((s) => JSON.parse(s));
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
