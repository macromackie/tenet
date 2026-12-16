import { test, expect } from "bun:test";
import { check, fixture, verifier } from "./driver.ts";
import { Effect } from "effect";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
for (const red of [false, true])
  test("verified complete replay and cold parity, red=" + red, async () => {
    using repo = fixture();
    const script = { calls: 0, red };
    const run = () => Effect.runPromise(check(repo.root, script));
    const first = await run();
    expect(first.exit).toBe(red ? 1 : 0);
    expect(first.complete).toBe(true);
    expect(first.rows[0]?.elapsedMs).toBeGreaterThan(0);
    const second = await run();
    expect(second.replayedFrom).toBe("R1");
    expect(second.rows[0]?.why).toEqual([]);
    expect(second.rows[0]?.elapsedMs).toBe(0);
    expect(second.rows[0]?.state).toBe(red ? "fail" : "unchanged");
    expect(second.findings).toEqual(first.findings);
    expect(second.probes.launches + second.spend.requests).toBe(0);
    expect((await run()).claims[0]?.origin?.run).toBe("R1");
    expect(script.calls).toBe(1);
    writeFileSync(join(repo.root, "unrelated.md"), "x");
    const changed = await run();
    expect(changed.replayedFrom).toBeNull();
    expect(script.calls).toBe(red ? 2 : 1);
    const fresh = await Effect.runPromise(check(repo.root, { ...script, fresh: true }));
    expect(fresh.exit).toBe(changed.exit);
    expect(fresh.spend.requests).toBe(1);
    expect(fresh.findings).toEqual(changed.findings);
  });

test("reverse caller, transitive caller, model and effort changes explain reopening", async () => {
  using repo = fixture();
  const run = (v = verifier) => Effect.runPromise(check(repo.root, { calls: 0, verifier: v }));
  await run();
  writeFileSync(
    join(repo.root, "src/jobs.ts"),
    'import {send} from "./mail"; export const job=send',
  );
  const jobs = await run();
  expect(jobs.rows[0]?.why.map((w) => w.detail)).toContain(
    "caller added · src/jobs.ts → src/mail.ts",
  );
  writeFileSync(join(repo.root, "src/ui.ts"), 'import {job} from "./jobs"; export const ui=job');
  expect((await run()).claims[0]?.why.some((w) => w.key.includes("ui.ts"))).toBeTrue();
  const changed = await run({
    ...verifier,
    fast: { ...verifier.fast, modelId: "other", effort: "low" },
  });
  expect(changed.claims[0]?.why.map((w) => w.kind)).toEqual(["effort", "model"]);
  expect(changed.spend.requests).toBe(1);
});
test("embedded predicates replay a complete red without launching", async () => {
  using repo = fixture();
  const path = join(repo.root, "tenet.toml");
  writeFileSync(path, 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"\n');
  writeFileSync(join(repo.root, "src/mail.ts"), "export const x=1\n" + "// long\n".repeat(305));
  const invoke = () => Effect.runPromise(check(repo.root, { calls: 0 }));
  const first = await invoke();
  expect(first.probes.launches).toBeGreaterThan(0);
  expect(first.exit).toBe(1);
  expect(first.complete).toBeTrue();
  const replay = await invoke();
  expect(replay.replayedFrom).toBe("R1");
  expect(replay.probes.launches).toBe(0);
  expect(replay.findings).toEqual(first.findings);
  writeFileSync(join(repo.root, "unrelated.md"), "irrelevant");
  const edited = await invoke();
  expect(edited.exit).toBe(1);
  expect(edited.rows.find((r) => r.id === "universal@1#file-ceiling")?.state).toBe("fail");
  expect(edited.probes.launches).toBeGreaterThan(0);
  expect(edited.spend.requests).toBe(0);
});

test("adding the first implementation reopens a previously empty relation", async () => {
  using repo = fixture();
  writeFileSync(join(repo.root, "src/mail.ts"), "export interface Mail {}");
  const run = () => Effect.runPromise(check(repo.root, { calls: 0 }));
  expect((await run()).exit).toBe(0);
  writeFileSync(
    join(repo.root, "src/smtp.ts"),
    'import type {Mail} from "./mail"; export class Smtp implements Mail {}',
  );
  const r = await run();
  expect(r.spend.requests).toBe(1);
  expect(
    r.claims[0]?.why.some(
      (w) => w.kind === "implementation" && w.key === "head/src/smtp.ts" && !w.before,
    ),
  ).toBeTrue();
});
import { openProject, plan } from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { dependencies, delta, type Inputs, type Evidence } from "../../src/check/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
const resolve = Effect.fnUntraced(function* (root: string) {
  const project = yield* openProject({ root, base: null }, standards);
  const checklist = yield* plan(project, "all");
  const claim = checklist.claims.find((c) => c.clause === "mail#send" && c.cell === "head/head");
  if (!claim) throw Error("Missing claim");
  const menu = { targets: [], consumers: [], digest: fingerprint(["menu/2", [], []]) };
  const ctx: Inputs = {
    project,
    plan: checklist,
    menu,
    verifier,
    probes: {
      menu,
      peek: () => Effect.die("unexpected"),
      await: () => Effect.die("unexpected"),
      start: () => Effect.die("unexpected"),
      drain: () => Effect.void,
    },
  };
  const search: Evidence = {
    claim: claim.id,
    cell: claim.cell,
    kind: "search",
    id: "E1",
    side: "head",
    source: project.head.snapshot.id,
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
test("large caller sets stay compact and invalidate when a caller changes", async () => {
  using repo = fixture();
  const write = (i: number, n: number) =>
    writeFileSync(
      join(repo.root, "src/job" + i + ".ts"),
      'import { send } from "./mail"; export const job = send + ' + n,
    );
  for (let i = 0; i < 250; i++) write(i, i);
  const inputs = Effect.gen(function* () {
    const { ctx, claim } = yield* resolve(repo.root);
    return yield* dependencies(ctx, claim, []);
  });
  const before = await Effect.runPromise(Effect.scoped(inputs));
  expect(before.closed).toBeTrue();
  expect(Buffer.byteLength(JSON.stringify(before))).toBeLessThan(15000);
  write(83, 987);
  const after = await Effect.runPromise(Effect.scoped(inputs));
  expect(delta(before.facts, after.facts).some((w) => w.kind === "file")).toBeTrue();
});

test("negative search, generated absence, policy, roles, checker and seed have distinct facts", async () => {
  using repo = fixture();
  const write = (p: string, text: string) => writeFileSync(join(repo.root, p), text);
  write(
    "tenet.toml",
    'version=1\n[pack]\nuse=[]\n[policy]\nprofile="strict"\n[roles]\ngenerated=["src/model.ts"]\n',
  );
  write("src/mail.ts", 'import {M} from "./model"; export type Mail=M');
  write(".gitignore", "src/model.ts\n");
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { ctx, claim, search } = yield* resolve(repo.root);
        const before = yield* dependencies(ctx, claim, [search]);
        expect(before.facts.some((f) => f.kind === "missing generated input")).toBeTrue();
        write("src/model.ts", "export type M=string");
        write("notes.txt", "send");
        const after = yield* resolve(repo.root);
        const project = { ...after.ctx.project, seed: ctx.project.base };
        const changed = yield* dependencies(
          { ...after.ctx, project },
          { ...after.claim, binding: { kind: "embedded", rule: "changed" } },
          [search],
        );
        const kinds = delta(before.facts, changed.facts).map((w) => w.kind);
        for (const kind of ["generated input", "seen", "checker", "seed"])
          expect(kinds).toContain(kind);
        const head = project.head;
        const config = head.policy.config;
        if (!config) throw Error("Missing policy");
        const policy = {
          ...head.policy,
          config: { ...config, roles: { generated: [] } },
          contracts: head.policy.contracts.map((c) => ({
            ...c,
            sourceHash: fingerprint("changed Rules"),
          })),
        };
        const edited = yield* dependencies(
          { ...ctx, project: { ...project, head: { ...head, policy } } },
          claim,
          [search],
        );
        expect(delta(before.facts, edited.facts).map((w) => w.kind)).toEqual(
          expect.arrayContaining(["roles", "policy"]),
        );
      }),
    ),
  );
});

import { problem } from "../../src/check/index.ts";
for (const code of ["cancelled", "budget"])
  test(code + " retains the latch and cannot be replayed", async () => {
    using repo = fixture();
    const stop = problem("Stopped", code);
    const partial = await Effect.runPromise(check(repo.root, { calls: 0, red: true, stop }));
    expect(partial.findings[0]?.blocking).toBeTrue();
    expect(partial.complete).toBeFalse();
    expect(partial.exit).toBe(code === "cancelled" ? 130 : 1);
    const next = await Effect.runPromise(check(repo.root, { calls: 0, red: true }));
    expect(next.spend.requests).toBe(1);
    expect(next.replayedFrom).toBeNull();
  });
