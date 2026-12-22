import { Command } from "../../src/check/checklist/commands.ts";
import { silent } from "../../src/check/run/coordination.ts";
import { commit, directory } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect, Layer } from "effect";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import * as C from "../../src/check/index.ts";
import { ProbeLive, defaults } from "../../src/tools/index.ts";
import { SandboxLive } from "../../src/sandbox/index.ts";
import { storageLayer } from "../../src/storage/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";

export const policyPath = ".contracts/mail/CONTRACT.md";
export const policy =
  '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["src/mail.ts"]\n---\n## Delivery {#send}\nOnly send once.';
export const source = "export const send=1";
export function budget(wallMs: number) {
  const startedMs = Date.now();
  return { startedMs, deadlineMs: startedMs + wallMs };
}
export function fixture(setup?: (root: string) => void) {
  const repo = directory();
  const { root } = repo;
  repo.write(policyPath, policy);
  repo.write("src/mail.ts", source);
  setup?.(root);
  commit(root);
  function run(script: Script = { calls: 0 }) {
    return Effect.runPromise(check(root, script));
  }
  return { ...repo, run };
}
const key = fingerprint("fixture");
const choice = { provider: "script", modelId: "test", effort: "high" };
export const verifier: C.Verifier = {
  engine: key,
  tools: key,
  trust: key,
  settings: key,
  skills: key,
  coordinator: choice,
  worker: choice,
};
export type Script = {
  scope?: "all" | "changed";
  sandbox?: typeof SandboxLive;
  base?: string;
  calls: number;
  red?: boolean;
  fresh?: boolean;
  unavailable?: boolean;
  probesOnly?: boolean;
  verifier?: C.Verifier;
  edit?: boolean;
  stop?: C.CheckError;
  wall?: number;
};
const defect = {
  subject: "src/mail.ts",
  location: {
    path: "src/mail.ts",
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: source.length + 1,
  },
  anchor: source,
  observed: "twice",
  expected: "once",
  consequence: "duplicate",
  code: "repeat",
  guidance: "SECRET_FIX",
};
function harness(job: C.ReviewJob) {
  let doc = job.initial,
    step = 0;
  const commitBatch = Effect.fnUntraced(function* (ops: readonly C.Op[]) {
    let draft = doc;
    const replies = [];
    for (const op of ops) {
      const next = C.reduce(job.plan, job.probes.menu, draft, op);
      if (!next.reply.ok) return yield* C.problem(next.reply.errors.join(", "));
      replies.push(next.reply);
      draft = next.doc;
    }
    doc = draft;
    return replies;
  });
  const commit = Effect.fnUntraced(function* (op: C.Op) {
    const [reply] = yield* commitBatch([op]);
    return reply ?? (yield* C.problem("Missing operation reply"));
  });
  const send = Effect.fnUntraced(function* (cmd: Command, conversation = 1) {
    const op =
      conversation === 0
        ? C.host(doc.run, cmd, 1)
        : C.operation(
            doc.run,
            {
              actor: conversation === 1 ? "root" : "worker",
              task: conversation,
              conversation,
              callId: "call" + step++,
              atMs: 1,
              step: cmd.kind,
            },
            cmd,
          );
    const checked = yield* C.validate(job.project, job.plan, doc, op, job.store.get);
    const reply = yield* commit(checked);
    expect(reply.errors).toEqual([]);
    return reply.ids;
  });
  function current(id: string) {
    const c = doc.claims.find((x) => x.id === id);
    if (!c) return expect.unreachable("Missing claim " + id);
    return C.part(c);
  }
  return { current, send, commit, commitBatch, snapshot: () => doc };
}
type Harness = ReturnType<typeof harness>;
function observe(job: C.ReviewJob, send: Harness["send"], c: C.Claim, conversation: number) {
  return Effect.gen(function* () {
    const evidence: C.Evidence[] = [];
    for (const path of [policyPath, "src/mail.ts"]) {
      const file = job.project.head.snapshot.file(path);
      if (!file) return expect.unreachable(path);
      const text = new TextDecoder().decode(yield* job.store.get(file.hash));
      const lines = text.split("\n");
      evidence.push({
        id: "host",
        claim: c.id,
        cell: c.cell,
        side: "head",
        kind: path === policyPath ? "policy" : "file",
        source: file.hash,
        location: {
          path,
          line: 1,
          column: 1,
          endLine: lines.length,
          endColumn: (lines.at(-1)?.length ?? 0) + 1,
        },
        excerpt: file.hash,
        conversation,
        task: conversation,
        call: "read",
        receipt: null,
        truncated: false,
        origin: null,
      });
    }
    return yield* send({ kind: "observe", evidence }, conversation);
  });
}
const challenge = Effect.fnUntraced(function* (
  job: C.ReviewJob,
  h: Harness,
  c: C.Claim,
  d: C.Decision,
  script: Script,
) {
  const { send, current } = h;
  const proposal = h.snapshot().proposals.at(-1)?.id ?? "missing";
  const p = current(c.id);
  yield* send({
    kind: "assign",
    batch: {
      id: "B1",
      role: "worker",
      effort: "high",
      parts: [p],
      proposal,
      worker: "W1",
      conversation: 2,
      task: 2,
      submission: 1,
      answer: null,
      status: "assigned",
      reports: [],
      deadlineMs: 100,
    },
  });
  const independent = yield* observe(job, send, c, 2);
  yield* send(
    {
      kind: "report",
      batch: "B1",
      decisions: [{ ...d, part: p, refs: independent, proposal, outcome: "proposeFailure" }],
    },
    2,
  );
  expect(h.snapshot().rows[0]?.state).toBe("fail");
  if (script.stop) return yield* script.stop;
  yield* send({ kind: "settleBatch", batch: "B1", answer: 5, expired: false }, 0);
});
const settleProbes = Effect.fnUntraced(function* (job: C.ReviewJob, h: Harness) {
  const ready = [];
  for (const target of h.snapshot().activity.targets) {
    if (h.snapshot().settledProbes.some((p) => p.target === target)) continue;
    const settled = yield* job.probes
      .await(target)
      .pipe(Effect.mapError((e) => C.problem(e.message)));
    if (settled.state === "settled") ready.push({ target, settled });
  }
  if (ready.length) yield* h.commitBatch(yield* job.commitProbes(ready));
});
function scripted(job: C.ReviewJob, script: Script): C.Session {
  const h = harness(job),
    { send, current, commit } = h;
  let invoked = false;
  const doc = job.initial;
  const coordinate = Effect.fnUntraced(function* (content: string) {
    expect(Buffer.byteLength(content)).toBeLessThanOrEqual(4000);
    script.calls++;
    invoked = true;
    writeFileSync(join(job.lease.directory, "log.jsonl"), JSON.stringify({ content }) + "\n");
    if (script.edit) writeFileSync(join(job.project.revision.root, "late.ts"), "late");
    yield* settleProbes(job, h);
    if (script.probesOnly) return yield* C.problem("Review provider unavailable", "provider");
    for (const c of h.snapshot().claims) {
      if (c.settled) continue;
      expect(c.state).toBe("running");
      const refs = yield* observe(job, send, c, 1);
      const d: C.Decision = {
        id: "host",
        worker: "root",
        part: current(c.id),
        outcome: script.red ? "proposeFailure" : "pass",
        reason: "Only one path",
        counterexample: "No retry",
        refs,
        receipts: [],
        defects: script.red ? [defect] : [],
        proposal: null,
      };
      yield* send({ kind: "update", accept: [], decide: [d], reopen: [] });
      if (script.red) yield* challenge(job, h, c, d, script);
    }
    yield* send({ kind: "finish", accept: [], decide: [] });
  });
  const links = entries(doc);
  return {
    snapshot: () => Effect.sync(h.snapshot),
    commit,
    commitBatch: h.commitBatch,
    coordinate: script.unavailable
      ? () => C.problem("Review provider unavailable", "provider")
      : coordinate,
    stop: () => Effect.succeed({ ...C.emptySpend, requests: Number(invoked) }),
    close: () => Effect.succeed(invoked ? links : []),
  };
}
export function check(root: string, script: Script, storage = storageLayer(root)) {
  const coordinator = Layer.succeed(C.Coordinator, {
    verifier: script.verifier ?? verifier,
    maxWallMs: script.wall ?? 30000,
    count: Buffer.byteLength,
    open: (job) => Effect.succeed(scripted(job, script)),
  });
  const layers = Layer.mergeAll(
    coordinator,
    storage,
    silent,
    ProbeLive.pipe(Layer.provide(script.sandbox ?? SandboxLive)),
  );
  return C.driver({
    root,
    scope: script.scope ?? "all",
    base: script.base ?? null,
    fresh: script.fresh ?? false,
    limits: defaults,
  }).pipe(Effect.provide(layers));
}

function entries(doc: C.ChecklistDoc) {
  const links: C.EntryLink[] = ["a", "b"].map((call) => ({
    conversation: 1,
    entry: 7,
    task: 1,
    kind: "assistant",
    worker: "root",
    call,
    rows: ["mail"],
    claims: doc.claims.map((c) => c.id),
    artifact: null,
  }));
  return links;
}
