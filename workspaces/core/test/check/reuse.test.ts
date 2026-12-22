import { validatePrior } from "../../src/check/history/reuse.ts";
import { scoped, write } from "../fixture.ts";
import { test, expect } from "bun:test";
import { fixture, verifier } from "./driver.ts";
import { config, fake, output, inventory, open } from "../tools/probe.ts";
import { Context, Effect, Layer, Tracer } from "effect";
import { RunStore, type Evidence, problem } from "../../src/check/index.ts";
import { storageLayer } from "../../src/storage/index.ts";
test.concurrent("reverse caller, transitive caller, model and effort changes explain reopening", async () => {
  using repo = fixture();
  const run = (v = verifier) => repo.run({ calls: 0, verifier: v });
  await run();
  repo.write("src/jobs.ts", 'import {send} from "./mail"; export const job=send');
  const jobs = await run();
  expect(jobs.rows[0]?.why.map((w) => w.detail)).toContain(
    "caller added · src/jobs.ts → src/mail.ts",
  );
  repo.write("src/ui.ts", 'import {job} from "./jobs"; export const ui=job');
  expect((await run()).claims[0]?.why.some((w) => w.key.includes("ui.ts"))).toBeTrue();
  const changed = await run({
    ...verifier,
    worker: { ...verifier.worker, modelId: "other", effort: "low" },
  });
  expect(changed.claims[0]?.why.map((w) => w.kind)).toEqual(["effort", "model"]);
  expect(changed.spend.requests).toBe(1);
});
test.concurrent("reviewer changes reopen semantic claims and preserve deterministic roots and receipts", async () => {
  using repo = fixture((root) => {
    write(root, "tenet.toml", config("typescript@2"));
    const compilerOptions = { strict: true, noUncheckedIndexedAccess: true };
    write(root, "tsconfig.json", JSON.stringify({ compilerOptions }));
  });
  const sandbox = fake(({ argv }) =>
    Effect.succeed(output(argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : "")),
  );
  const first = await repo.run({ calls: 0, sandbox });
  const changed = {
    ...verifier,
    engine: fingerprint("new engine"),
    skills: fingerprint("new instructions"),
    tools: fingerprint("new schema"),
    coordinator: { ...verifier.coordinator, modelId: "other" },
    worker: { ...verifier.worker, effort: "low" },
  };
  const warm = await repo.run({ calls: 0, sandbox, verifier: changed });
  const semantic = warm.claims.find((c) => c.row === "mail");
  expect(semantic?.why.map((w) => w.kind)).toEqual(["effort", "model", "review"]);
  expect(semantic?.dependencies).not.toBe(first.claims.find((c) => c.row === "mail")?.dependencies);
  expect(warm.probes.launches).toBe(0);
  for (const row of ["typescript@1#tsc", "typescript@2#named-arguments"]) {
    const before = first.claims.find((c) => c.row === row);
    const after = warm.claims.find((c) => c.row === row);
    if (!before || !after) throw Error("Missing claim " + row);
    expect(before.state).toBe("pass");
    expect(after.state).toBe("unchanged");
    expect(after.why).toEqual([]);
    expect(before.dependencies).toBeString();
    expect(after.dependencies).toBe(before.dependencies);
    expect(before.receipts.length).toBeGreaterThan(0);
    expect(after.receipts).toEqual(before.receipts);
  }
  const fresh = await repo.run({ calls: 0, sandbox, verifier: changed, fresh: true });
  expect(fresh.exit).toBe(warm.exit);
  expect(fresh.findings).toEqual(warm.findings);
});
test.concurrent("embedded predicates replay a complete red without launching", async () => {
  using repo = fixture();
  repo.write("tenet.toml", config("universal@1"));
  repo.write("src/mail.ts", "export const x=1\n" + "// long\n".repeat(305));
  const first = await repo.run();
  expect(first.probes.launches).toBeGreaterThan(0);
  expect(first.exit).toBe(1);
  expect(first.complete).toBeTrue();
  const replay = await repo.run();
  expect(replay.replayedFrom).toBe("R1");
  expect(replay.probes.launches).toBe(0);
  expect(replay.findings).toEqual(first.findings);
  repo.write("unrelated.md", "irrelevant");
  const edited = await repo.run();
  expect(edited.exit).toBe(1);
  expect(edited.rows.find((r) => r.id === "universal@1#file-ceiling")?.state).toBe("fail");
  expect(edited.probes.launches).toBeGreaterThan(0);
  expect(edited.spend.requests).toBe(1);
});

test.concurrent("adding the first implementation reopens a previously empty relation", async () => {
  using repo = fixture();
  repo.write("src/mail.ts", "export interface Mail {}");
  expect((await repo.run()).exit).toBe(0);
  repo.write(
    "src/smtp.ts",
    'import type {Mail} from "./mail"; export class Smtp implements Mail {}',
  );
  const r = await repo.run();
  expect(r.spend.requests).toBe(1);
  const why = r.claims[0]?.why.find((w) => w.key === "head/src/smtp.ts");
  expect(why).toMatchObject({ kind: "implementation", before: null });
});
import { claimRoot, dependencies } from "../../src/check/history/dependencies.ts";
import { type Inputs } from "../../src/check/history/invalidation.ts";
import { delta } from "../../src/check/history/invalidation.ts";
import { DerivedSummaryStore, fingerprint } from "../../src/snapshot/index.ts";
import { SummaryFiles } from "../graph/summary-store.ts";
function refs(...evidence: Evidence[]) {
  return { workers: [], evidence, consultations: [], deliveries: [] };
}
const resolve = Effect.fnUntraced(function* (root: string) {
  const input = yield* inventory(root);
  const probes = yield* open(input);
  const ctx: Inputs = { ...input, probes, menu: probes.menu, verifier };
  const claim = ctx.plan.claims.find((c) => c.clause === "mail#send" && c.cell === "head/head");
  if (!claim) throw Error("Missing claim");
  const search: Evidence = {
    claim: claim.id,
    cell: claim.cell,
    kind: "search",
    id: "E1",
    side: "head",
    source: ctx.project.head.snapshot.id,
    location: null,
    excerpt: fingerprint(["search", "send", "**", []]),
    receipt: null,
    conversation: 1,
    task: 1,
    call: "search",
    truncated: false,
    origin: null,
  };
  return { ctx, claim, search };
});
test("persisted relations skip traversal and preserve compact claim roots until an edit", async () => {
  using repo = fixture();
  const write = (i: number, n: number) =>
    repo.write(`src/job${i}.ts`, `import { send } from "./mail"; export const job = send + ${n}`);
  for (let i = 0; i < 250; i++) write(i, i);
  const store = new SummaryFiles(repo.root);
  const calls: string[] = [];
  const tracer = Tracer.make({
    span(options) {
      if (["tenet.graph.closure", "tenet.graph.reverse"].includes(options.name))
        calls.push(options.name);
      return Tracer.nativeTracer.span(options);
    },
  });
  const run = (fresh = false, extraRoots: string[] = []) =>
    scoped(function* () {
      const { ctx, claim } = yield* resolve(repo.root).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      const rule = { ...claim, policyPaths: [...claim.policyPaths, ...extraRoots] };
      return yield* dependencies({ ...ctx, fresh, cache: new Map() }, rule, refs()).pipe(
        Effect.withTracer(tracer),
      );
    });
  const before = await run();
  expect(calls).toContain("tenet.graph.closure");
  calls.length = 0;
  const warm = await run();
  expect(warm).toEqual(before);
  expect(claimRoot(warm)).toBe(claimRoot(before));
  expect(calls).toEqual([]);
  expect(claimRoot(await run(true))).toBe(claimRoot(before));
  expect(calls).toContain("tenet.graph.closure");
  calls.length = 0;
  await run(false, ["other.ts"]);
  expect(calls).toContain("tenet.graph.closure");
  expect(before.closed).toBeTrue();
  expect(Buffer.byteLength(JSON.stringify(before))).toBeLessThan(15000);
  write(83, 987);
  calls.length = 0;
  const after = await run();
  expect(calls.filter((name) => name === "tenet.graph.closure")).toHaveLength(1);
  expect(delta(before.facts, after.facts).some((w) => w.kind === "file")).toBeTrue();
});

test.concurrent("negative search, generated absence, policy, roles, checker and seed have distinct facts", async () => {
  using repo = fixture();
  const { write } = repo;
  write("tenet.toml", config() + '[roles]\ngenerated=["src/model.ts"]\n');
  write("src/mail.ts", 'import {M} from "./model"; export type Mail=M');
  write(".gitignore", "src/model.ts\n");
  await scoped(function* () {
    const { ctx, claim, search } = yield* resolve(repo.root);
    const before = yield* dependencies(ctx, claim, refs(search));
    expect(before.facts.some((f) => f.kind === "missing generated input")).toBeTrue();
    write("src/model.ts", "export type M=string");
    write("notes.txt", "send");
    const after = yield* resolve(repo.root);
    const project = { ...after.ctx.project, seed: ctx.project.base };
    const changed = yield* dependencies(
      { ...after.ctx, project },
      { ...after.claim, binding: { kind: "embedded", rule: "changed" } },
      refs(search),
    );
    const kinds = delta(before.facts, changed.facts).map((w) => w.kind);
    for (const kind of ["generated input", "seen", "checker", "seed"])
      expect(kinds).toContain(kind);
    const head = project.head;
    const config = head.policy.config;
    if (!config) throw Error("Missing policy");
    const sourceHash = fingerprint("changed Rules");
    const policy = {
      ...head.policy,
      config: { ...config, roles: { generated: [] } },
      contracts: head.policy.contracts.map((c) => ({ ...c, sourceHash })),
    };
    const updated = { ...project, head: { ...head, policy } };
    const edited = yield* dependencies({ ...ctx, project: updated }, claim, refs(search));
    expect(delta(before.facts, edited.facts).map((w) => w.kind)).toEqual(
      expect.arrayContaining(["roles", "policy"]),
    );
  });
});

for (const code of ["cancelled", "budget"])
  test.concurrent(code + " retains the latch and cannot be replayed", async () => {
    using repo = fixture();
    const stop = problem("Stopped", code);
    const partial = await repo.run({ calls: 0, red: true, stop });
    expect(partial.findings[0]?.blocking).toBeTrue();
    expect(partial.complete).toBeFalse();
    expect(partial.exit).toBe(code === "cancelled" ? 130 : 1);
    const next = await repo.run({ calls: 0, red: true });
    expect(next.spend.requests).toBe(1);
    expect(next.replayedFrom).toBeNull();
  });

test.concurrent("class methods keep dependency boundaries closed for replay and warm reuse", async () => {
  using repo = fixture();
  repo.write("src/mail.ts", "export class Mail { send() { return 1; } }");
  const script = { calls: 0 };
  const first = await repo.run(script);
  expect(first.exit).toBe(0);
  expect(first.claims[0]?.dependencies).toBeString();
  const replay = await repo.run(script);
  expect(replay.replayedFrom).toBe("R1");
  expect(replay.probes.launches + replay.spend.requests).toBe(0);
  repo.write("unrelated.md", "note");
  const warm = await repo.run(script);
  expect(warm.claims[0]?.state).toBe("unchanged");
  expect(warm.spend.requests).toBe(0);
  repo.write("src/mail.ts", "export class Mail { send() { return 2; } }");
  const edited = await repo.run(script);
  expect(edited.claims[0]?.state).toBe("pass");
  expect(edited.spend.requests).toBe(1);
});

test.concurrent("decisive prior mismatches reopen before observations and graph reconstruction", async () => {
  using repo = fixture();
  const report = await repo.run();
  await scoped(function* () {
    const { ctx, claim } = yield* resolve(repo.root);
    const history = Context.get(yield* Layer.build(storageLayer(repo.root)), RunStore);
    yield* history.beginCheck?.() ?? Effect.void;
    const archive = yield* history.read(report.run);
    const proof = history.verifiedProof?.(archive);
    const saved = report.claims.find((c) => c.id === claim.id);
    const entry = proof?.roots.claims.find((r) => r.id === claim.id);
    if (!saved || !proof || !entry) return yield* Effect.die("Missing verified claim");
    const { manifest, seal } = archive;
    const prior = { claim: saved, run: report.run, manifest, proof: seal.proofs };
    const reads: string[] = [];
    const monitored = {
      ...archive,
      get: (key: typeof archive.manifest) => {
        reads.push(key);
        return archive.get(key);
      },
    };
    const proofs = new Map([[manifest, proof]]);
    const input = { ...ctx, archive: monitored, claim, proofs, cache: new Map() };
    const head = ctx.project.head;
    const sourceHash = fingerprint("new policy");
    const contracts = head.policy.contracts.map((c) => ({ ...c, sourceHash }));
    const policy = { ...head.policy, contracts };
    const project = { ...ctx.project, head: { ...head, policy } };
    repo.write("src/mail.ts", "export const send=2");
    const edited = yield* resolve(repo.root);
    for (const [kind, changes] of [
      ["file", { project: edited.ctx.project }],
      ["policy", { project }],
      ["review", { verifier: { ...verifier, trust: fingerprint("new trust") } }],
      ["review", { verifier: { ...verifier, engine: fingerprint("new engine") } }],
      ["scope", { claim: { ...claim, requirement: fingerprint("new requirement") } }],
    ] as const) {
      const result = yield* validatePrior({ ...input, ...changes }, prior);
      expect(result.kind === "open" && result.why.map((w) => w.kind)).toContain(kind);
      expect(input.cache.size).toBe(0);
      expect(reads).toEqual([seal.head]);
    }
    expect((yield* validatePrior(input, prior)).kind).toBe("carry");
    expect(input.cache.size).toBeGreaterThan(0);
    expect(reads).toEqual([seal.head, entry.observations]);
  });
});
