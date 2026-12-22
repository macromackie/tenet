import { budget } from "../check/driver.ts";
import { test, expect } from "bun:test";
import { Effect, Layer } from "effect";
import {
  fauxAssistantMessage,
  type TranscriptContext,
  type FauxResponseFactory,
} from "@earendil-works/pi-ai";
import { fixture as projectFixture, options, script } from "./harness.ts";
import { assignment as packet, tools } from "./challenge.ts";
import { reviewLayer, reviewProviderLayer, scanArchive } from "../../src/review/index.ts";
import { openProject, plan } from "../../src/contracts/index.ts";
import { ProbeService, ProbeLive, standards, defaults } from "../../src/tools/index.ts";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { storageLayer } from "../../src/storage/index.ts";
import { Coordinator, RunStore, problem, type ReviewJob } from "../../src/check/index.ts";
import { initial } from "../../src/check/checklist/reducer.ts";
import { probeStore } from "../../src/check/history/run-store.ts";
import { mailSubject, resilience, writeMail, writeTests } from "../check/mail-rubric.ts";
import { rubricPlan } from "../../src/check/maintenance/rubric-plan.ts";
import { storeMaintenance } from "../../src/check/maintenance/maintenance-receipt.ts";
import { fingerprint } from "../../src/snapshot/index.ts";

function fixture() {
  const repo = projectFixture();
  writeMail(repo.root);
  writeTests(repo.root);
  return repo;
}

const settings = { ...options, worker: { ...options.worker, modelId: "quick" } };
const criteria = [
  "decision-owner",
  "test-resilience",
  "lifecycle-owner",
  "capability-boundary",
] as const;
const prepare = Effect.fnUntraced(function* (root: string, count: number) {
  const store = yield* RunStore;
  const project = yield* openProject({ root, base: null, missingBase: "gap" }, standards);
  const checklist = yield* plan(project, "all");
  const probes = yield* (yield* ProbeService).open(
    project,
    checklist,
    probeStore(store),
    false,
    defaults,
  );
  const lease = yield* store.acquire(
    fingerprint("rubric"),
    false,
    budget(options.limits.maxWallMs),
  );
  if ("joined" in lease) return yield* problem("Unexpected joined review");
  const doc = initial(lease.run, lease.identity, checklist, probes.menu);
  const job: ReviewJob = {
    project,
    store,
    plan: checklist,
    probes,
    lease,
    previous: null,
    initial: {
      ...doc,
      phase: "finishing",
      activity: { ...doc.activity, deadlineMs: lease.deadlineMs },
    },
    progress: { emit: () => Effect.void },
    commitProbes: () => Effect.fail(problem("Unplanned probe")),
  };
  const subjects = criteria.slice(0, count).map((criterion) => mailSubject(criterion));
  const planned = yield* rubricPlan(project.head.snapshot, subjects);
  return { job, planned };
});

function audit(root: string, step: FauxResponseFactory, count = 1, limits = options.limits) {
  const provider = script(step);
  const layers = Layer.mergeAll(
    ProbeLive.pipe(Layer.provide(SandboxLive)),
    storageLayer(root, scanArchive),
    reviewLayer({ ...settings, limits }).pipe(Layer.provide(reviewProviderLayer(provider))),
  );
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const coordinator = yield* Coordinator;
        const { job, planned } = yield* prepare(root, count);
        const session = yield* Effect.acquireRelease(coordinator.open(job), (s) =>
          s.stop().pipe(Effect.ensuring(s.close().pipe(Effect.orDie)), Effect.orDie),
        );
        if (!session.assess) return yield* problem("Missing assess");
        const { snapshot, policy } = job.project.head;
        const inputs = {
          snapshot: snapshot.id,
          policy: policy.digest,
          verifier: coordinator.verifier,
          history: null,
        };
        const { receipt, judgments } = yield* storeMaintenance(
          job.store,
          planned,
          inputs,
          session.assess,
        );
        if (process.env.TENET_RUBRIC_KILL === "settled") process.kill(process.pid, "SIGKILL");
        const spend = yield* session.stop();
        const doc = yield* session.snapshot();
        const links = yield* session.close();
        return { judgments, receipt, spend, doc, links, calls: provider.state.callCount };
      }),
    ).pipe(Effect.provide(layers)),
  );
}

function vote(ctx: TranscriptContext, value: 0 | 1, ref?: string) {
  const { criterion, excerpts } = packet(ctx);
  const refs = [ref ?? excerpts[0].ref, excerpts[1].ref];
  const explanation =
    criterion === "test-resilience"
      ? resilience(value)
      : {
          reason:
            "The guard `if(sent)return 0` decides whether a retry counts as another delivery.",
          counterexample: "The client assigns `send(true)` directly without overriding the result.",
        };
  return fauxAssistantMessage(JSON.stringify({ kind: "judgment", value, refs, ...explanation }));
}

test.concurrent("one tool-free worker judgment settles under the original Pi assignment", async () => {
  using repo = fixture();
  const seen: string[] = [];
  const result = await audit(repo.root, (ctx, config, state, model) => {
    seen.push(model.id);
    expect(state.callCount).toBeGreaterThan(0);
    expect(config?.maxTokens).toBe(512);
    expect(tools(ctx)).toEqual([]);
    return vote(ctx, 1);
  });
  expect(seen).toEqual(["quick"]);
  expect(result.receipt.score.basisPoints).toBe(10000);
  expect(result.doc.batches).toHaveLength(0);
  expect(result.doc.decisions).toHaveLength(0);
  expect(result.spend.requests).toBe(1);
  for (const j of result.judgments) {
    const row = result.links.find((l) => l.entry === j.entry);
    expect(row).toMatchObject({
      conversation: j.conversation,
      worker: "rubric/" + j.task,
      rows: [],
      claims: [],
    });
    expect(row?.task).toBeNumber();
  }
});

test.concurrent("concurrent judgments settle in reverse order for their own criteria", async () => {
  using repo = fixture();
  const gates = Array.from({ length: 2 }, () => Promise.withResolvers<void>());
  const arrived: string[] = [];
  const returned: string[] = [];
  const result = await audit(
    repo.root,
    async (...[ctx, , , model]) => {
      const key = packet(ctx).criterion + "/" + model.id;
      const index = arrived.push(key) - 1;
      if (arrived.length === 2) gates[1]?.resolve();
      await gates[index]?.promise;
      returned.push(key);
      gates[index - 1]?.resolve();
      const missed = packet(ctx).criterion === "test-resilience";
      return vote(ctx, missed ? 0 : 1);
    },
    2,
  );
  expect(returned).toEqual(arrived.reverse());
  expect(result.receipt.score).toMatchObject({
    met: 1,
    missed: 1,
    lowerBasisPoints: 5000,
    upperBasisPoints: 5000,
    basisPoints: 5000,
  });
  expect(result.calls).toBe(2);
}, 20000);

test.concurrent("bad JSON, duplicate fields, invented refs and model-supplied identities stay gaps", async () => {
  using repo = fixture();
  const result = await audit(
    repo.root,
    (ctx) => {
      switch (packet(ctx).criterion) {
        case "decision-owner":
          return fauxAssistantMessage("{");
        case "lifecycle-owner":
          return vote(ctx, 1, "foreign");
        case "test-resilience":
          return fauxAssistantMessage('{"kind":"gap","reason":"x","task":"x"}');
        default:
          return fauxAssistantMessage('{"kind":"gap","reason":"x","reason":"y"}');
      }
    },
    4,
  );
  expect(result.calls).toBe(4);
  expect(result.receipt.score).toMatchObject({ gaps: 4, basisPoints: null });
  expect(
    result.judgments.every((j) => j.answer.kind === "gap" && j.answer.reason !== "y"),
  ).toBeTrue();
});

test.concurrent("an exhausted shared budget admits no additional judge calls", async () => {
  using repo = fixture();
  const result = await audit(repo.root, (ctx) => vote(ctx, 1), 2, {
    ...options.limits,
    maxCalls: 1,
  });
  expect(result.spend.requests).toBe(1);
  expect(result.calls).toBe(1);
  expect(result.receipt.score).toMatchObject({ met: 1, gaps: 1 });
});

test.concurrent("an unavailable provider and a spawn limit leave advisory gaps", async () => {
  using repo = fixture();
  const result = await audit(
    repo.root,
    () => {
      throw new Error("unavailable");
    },
    2,
    { ...options.limits, maxSpawns: 1 },
  );
  expect(result.calls).toBe(1);
  expect(result.receipt.score.gaps).toBe(2);
  expect(result.spend.requests).toBe(1);
});

const crashRoot = process.env.TENET_RUBRIC_ROOT;
if (crashRoot)
  test("rubric process fixture", async () => {
    await audit(
      crashRoot,
      (ctx) => {
        if (process.env.TENET_RUBRIC_KILL === "admitted") process.kill(process.pid, "SIGKILL");
        return vote(ctx, 1);
      },
      1,
      { ...options.limits, maxConcurrency: 1 },
    );
  });

for (const phase of ["settled", "admitted"]) {
  test.concurrent(
    "process death after " + phase + " preserves charges and committed judgments",
    async () => {
      using repo = fixture();
      const child = Bun.spawn(
        [
          process.execPath,
          "--no-env-file",
          "test",
          import.meta.path,
          "--test-name-pattern",
          "^rubric process fixture$",
        ],
        {
          env: { ...process.env, TENET_RUBRIC_ROOT: repo.root, TENET_RUBRIC_KILL: phase },
          stdout: "ignore",
          stderr: "pipe",
          timeout: 10000,
        },
      );
      const errors = await new Response(child.stderr).text();
      await child.exited;
      expect(child.signalCode, errors).toBe("SIGKILL");
      const result = await audit(repo.root, (ctx) => vote(ctx, 1), 1, {
        ...options.limits,
        maxConcurrency: 1,
      });
      expect(result.spend.requests).toBe(1);
      expect(result.spend.retries).toBe(0);
      expect(result.calls).toBe(0);
      if (phase === "settled") expect(result.receipt.score.met).toBe(1);
      else {
        expect(result.receipt.score.gaps).toBe(1);
        expect(result.spend.uncertainTokens).toBeGreaterThan(0);
      }
    },
    25000,
  );
}
