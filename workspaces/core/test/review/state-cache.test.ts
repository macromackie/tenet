import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai";
import { createRegistry, type Harness } from "@earendil-works/pi-durable";
import { Coordinator, driver, type ChecklistDoc, type ReviewJob } from "../../src/check/index.ts";
import { silent } from "../../src/check/run/coordination.ts";
import { defaults } from "../../src/tools/index.ts";
import { pendingGroups } from "../../src/review/agents/pending-groups.ts";
import { bindState, document, readState, snapshot } from "../../src/review/journal/pi-document.ts";
import { ctx, inspect, scopedHarness } from "../../src/review/journal/harness.ts";
import {
  detached,
  draftState,
  encodeState,
  rememberSeed,
  writeReduction,
} from "../../src/review/journal/checklist-state.ts";
import { check, direct, fixture, options, reviewServices, script } from "./harness.ts";

function withBatch(doc: ChecklistDoc, submission: number | null): ChecklistDoc {
  const claim = doc.claims[0];
  if (!claim) throw Error("Missing claim");
  return {
    ...doc,
    batches: [
      {
        id: "B1",
        role: "worker",
        effort: "low",
        parts: [
          {
            claim: claim.id,
            version: claim.version,
            attempt: claim.attempt,
            subjects: claim.subjects,
          },
        ],
        proposal: null,
        worker: "W1",
        conversation: 2,
        task: 10,
        submission,
        answer: null,
        status: "assigned",
        reports: [],
        deadlineMs: doc.activity.deadlineMs,
      },
    ],
  };
}

function corruptFirstClaim(state: unknown) {
  if (!state || typeof state !== "object" || !("claims" in state) || !Array.isArray(state.claims))
    throw Error("Unexpected draft state");
  const first: unknown = state.claims[0];
  if (!first || typeof first !== "object" || !("state" in first)) throw Error("Missing claim");
  Object.assign(first, { state: "corrupt" });
}

const verifyLiveCache = Effect.fnUntraced(function* (
  h: Harness,
  initial: ChecklistDoc,
  admitted: ChecklistDoc,
) {
  const owner = {};
  yield* Effect.promise(() =>
    h.commit(async (tx) => {
      const draft = await tx.doc(document);
      draft.state = encodeState(initial);
      draft.linkVersion = 3;
      rememberSeed(owner, initial);
    }, ctx),
  );
  yield* bindState(h, ctx, owner);
  expect(Object.is(yield* snapshot(h, owner), initial)).toBeTrue();
  expect(Object.is(yield* snapshot(h, owner), initial)).toBeTrue();

  const seenInTx = yield* Effect.promise(() =>
    h.commit(async (tx) => {
      const draft = await tx.doc(document);
      const before = draftState(owner, draft.state);
      writeReduction({ owner, draft, previous: before, doc: admitted });
      return { before, after: draftState(owner, draft.state) };
    }, ctx),
  );
  yield* bindState(h, ctx, owner);
  expect(Object.is(seenInTx.before, initial)).toBeTrue();
  expect(Object.is(seenInTx.after, admitted)).toBeTrue();

  const afterAdmit = yield* snapshot(h, owner);
  expect(Object.is(afterAdmit, admitted)).toBeTrue();
  expect(afterAdmit.version).toBe(initial.version);
  expect(afterAdmit.batches[0]?.submission).toBe(77);
  return afterAdmit;
});

const verifyColdDecode = Effect.fnUntraced(function* (h: Harness, admitted: ChecklistDoc) {
  const raw = yield* Effect.promise(() => h.snapshot(document, ctx));
  const coldCopy = detached(raw?.state);
  expect(coldCopy).toEqual(admitted);
  expect(Object.is(coldCopy, admitted)).toBeFalse();

  const legacy = Bun.zstdCompressSync(JSON.stringify(admitted)).toString("base64");
  expect((yield* Effect.result(readState(legacy)))._tag).toBe("Failure");
  for (const role of ["reviewer", "challenger"]) {
    const batches = admitted.batches.map(({ effort, ...batch }) => {
      void effort;
      return { ...batch, role };
    });
    const owner = {};
    rememberSeed(owner, admitted);
    expect((yield* Effect.result(readState({ ...admitted, batches }, owner)))._tag).toBe("Failure");
  }
  expect((yield* Effect.result(readState({ ...admitted, bogus: true })))._tag).toBe("Failure");
});

test.concurrent("live reads hit the cache, reflect same-version admit updates, and reject corruption", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  await check(repo.root, script(direct).stream, options, events);
  const seedDoc = events.at(-1);
  if (!seedDoc) throw Error("Missing seed checklist");
  const initial = withBatch(seedDoc, null);
  const admitted = withBatch(seedDoc, 77);
  const dir = join(repo.root, "state-cache");
  const config = { models: createModels(), registry: createRegistry() };

  await Effect.runPromise(
    scopedHarness(dir, config, (h) =>
      Effect.gen(function* () {
        yield* verifyLiveCache(h, initial, admitted);
        yield* verifyColdDecode(h, admitted);
      }),
    ),
  );

  const replay = await Effect.runPromise(inspect(dir, snapshot));
  expect(replay).toEqual(admitted);
  expect(Object.is(replay, admitted)).toBeFalse();

  await Effect.runPromise(
    scopedHarness(dir, config, (h) =>
      Effect.gen(function* () {
        yield* snapshot(h);
        yield* Effect.promise(() =>
          h.commit(async (tx) => corruptFirstClaim((await tx.doc(document)).state), ctx),
        );
        expect((yield* Effect.result(snapshot(h)))._tag).toBe("Failure");
      }),
    ),
  );
}, 20000);

function contract(id: string, count: number) {
  const clauses = Array.from(
    { length: count },
    (...[, i]) => `\n## Rule ${i + 1} {#r${i + 1}}\nEnforce rule ${i + 1}.`,
  ).join("");
  return `---\nid: ${id}\nkind: machine\nowner: team\ngoverns: ["mail.ts"]\n---${clauses}\n`;
}

function loadJob(root: string) {
  const env = Layer.merge(reviewServices(root, script(direct).stream), silent);
  let captured: ReviewJob | null = null;
  return Effect.runPromise(
    Effect.gen(function* () {
      const coordinator = yield* Coordinator;
      const open = Effect.fnUntraced(function* (job: ReviewJob) {
        captured = job;
        return yield* coordinator.open(job);
      });
      yield* driver({ root, scope: "all", base: null, fresh: true, limits: defaults }).pipe(
        Effect.provideService(Coordinator, { ...coordinator, open }),
      );
      if (!captured) throw Error("Missing job");
      return captured;
    }).pipe(Effect.provide(env)),
  );
}

test.concurrent("pendingGroups chunks auto-partitioned contracts to at most four claims per batch", async () => {
  using repo = fixture();
  repo.write(".contracts/mail/CONTRACT.md", contract("big", 10));
  repo.write(".contracts/small/CONTRACT.md", contract("small", 3));
  repo.write(".contracts/single/CONTRACT.md", contract("single", 1));
  const job = await loadJob(repo.root);
  const doc = job.initial;

  const auto = pendingGroups({ job, doc, partition: "auto" });
  expect(auto.map((group) => group.length)).toEqual([4, 4, 3, 2, 1]);
  expect(auto.every((group) => group.length <= 4)).toBeTrue();
  expect(new Set(auto.flat()).size).toBe(14);

  const byClaim = pendingGroups({ job, doc, partition: "claim" });
  expect(byClaim).toHaveLength(14);
  expect(byClaim.every((group) => group.length === 1)).toBeTrue();
  expect(pendingGroups({ job, doc })).toEqual(byClaim);

  const bigOnly = pendingGroups({ job, doc, rows: ["big"], partition: "auto" });
  expect(bigOnly.map((group) => group.length)).toEqual([4, 4, 2]);

  const firstBig = job.plan.claims.find((c) => c.row === "big")?.id;
  const settled: ChecklistDoc = {
    ...doc,
    claims: doc.claims.map((c) => (c.id === firstBig ? { ...c, settled: true } : c)),
  };
  const afterSettle = pendingGroups({ job, doc: settled, rows: ["big"], partition: "auto" });
  expect(afterSettle.map((group) => group.length)).toEqual([4, 4, 1]);
}, 20000);

import { evidenceById } from "../../src/review/journal/checklist-index.ts";

test("a journal append leaves the operation prefix unread and older observations isolated", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  await check(repo.root, script(direct).stream, options, events);
  const doc = events.at(-1);
  const op = doc?.operations.at(-1);
  const source = doc?.evidence.at(-1);
  if (!doc || !op || !source) throw Error("Missing journal");
  const operations = Array.from({ length: 9426 }, () => op);
  const previous = { ...doc, operations };
  const draft = { state: encodeState(previous) };
  const next = { ...source, id: "E99999" };
  let reads = 0;
  const appended = {
    ...doc,
    operations: new Proxy([...operations, op], {
      get(items, key, receiver) {
        if (typeof key === "string" && Number(key) < operations.length) reads++;
        return Reflect.get(items, key, receiver);
      },
    }),
    evidence: [...doc.evidence, next],
  };
  writeReduction({ owner: {}, draft, previous, doc: appended, appendEvidence: true });
  expect(reads).toBe(0);
  expect(evidenceById(previous, next.id)).toBeUndefined();
  expect(evidenceById(appended, next.id)).toBe(next);
  expect(detached(draft.state).operations).toHaveLength(9427);
});

test("heavier subjects dispatch first and equal weights retain plan order", async () => {
  using repo = fixture();
  repo.write(".contracts/small/CONTRACT.md", contract("small", 1));
  repo.write(".contracts/wide/CONTRACT.md", contract("wide", 1).replace("mail.ts", "*.ts"));
  repo.write("route.ts", "export const route=1");
  const job = await loadJob(repo.root);
  const claims = job.plan.claims.toSorted(
    (a, b) => Number(a.row === "wide") - Number(b.row === "wide"),
  );
  const plan = { ...job.plan, claims, sets: job.plan.sets, paths: job.plan.paths };
  const groups = pendingGroups({ job: { ...job, plan }, doc: job.initial, partition: "claim" });
  expect(groups).toEqual([["C3"], ["C1"], ["C2"]]);
});
