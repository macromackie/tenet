import { expect, test } from "bun:test";
import { Deferred, Effect, Exit, Fiber } from "effect";
import * as C from "../../src/contracts/index.ts";
import * as T from "../../src/tools/index.ts";
import * as S from "../../src/sandbox/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { coverage } from "../../src/tools/coverage.ts";
import {
  capture,
  config,
  fake,
  fixture,
  inventory,
  memory,
  open,
  output,
  scenario,
  target,
  write,
  type Inventory,
} from "./probe.ts";

const typescript = {
  "tenet.toml": config("typescript@1"),
  "tsconfig.json": "{}",
  "a.ts": "export const a=1",
};
function many(input: Inventory) {
  const first = input.plan.claims.find((c) => c.clause.endsWith("#tsc"));
  if (!first) throw new Error("Missing compiler");
  const claims = Array.from(
    { length: 34 },
    (...[, i]) =>
      ({
        ...first,
        id: fingerprint(["claim", i]),
        row: "api" + i,
        cell: i % 2 ? "base/head" : first.cell,
      }) satisfies C.PlanClaim,
  );
  const rows = claims.map(
    (c) =>
      ({
        id: c.row,
        claims: [c.id],
        kind: "contract",
        removed: false,
        owner: "team",
      }) satisfies C.PlanRow,
  );
  const body = {
    schema: input.plan.schema,
    scope: input.plan.scope,
    sets: input.plan.sets,
    paths: input.plan.paths,
    changes: [],
    gaps: [],
    claims,
    rows,
  };
  return { ...input, plan: { ...body, id: fingerprint(["tenet.plan/3", body]) } };
}
scenario("34 consumers share a compiler launch even when the first waiter cancels", function* () {
  const input = many(yield* inventory(yield* fixture(typescript)));
  const started = yield* Deferred.make<void>(),
    finish = yield* Deferred.make<void>();
  let launches = 0;
  const sandbox = fake(() =>
    Effect.gen(function* () {
      launches++;
      yield* Deferred.succeed(started, undefined);
      yield* Deferred.await(finish);
      return output();
    }),
  );
  const probes = yield* open(input, sandbox);
  expect(probes.menu.targets).toHaveLength(1);
  expect(probes.menu.consumers).toHaveLength(34);
  const id = target(probes, "tsc");
  expect(yield* probes.peek(id)).toEqual({ state: "ready" });
  expect(launches).toBe(0);
  const first = yield* Effect.forkScoped(probes.await(id));
  yield* Deferred.await(started);
  expect((yield* probes.start(id)).state).toBe("running");
  const second = yield* Effect.forkScoped(probes.await(id));
  yield* Fiber.interrupt(first);
  expect(Exit.hasInterrupts(yield* Fiber.await(first))).toBe(true);
  yield* Deferred.succeed(finish, undefined);
  const done = yield* Fiber.join(second);
  expect(done.receipt.result).toBe("pass");
  expect(Object.isFrozen(done.receipt)).toBe(true);
  const all = yield* Effect.forEach(probes.menu.consumers, (c) => probes.await(c.target), {
    concurrency: "unbounded",
  });
  expect(new Set(all.map((s) => s.object))).toEqual(new Set([done.object]));
  yield* probes.drain();
  expect(launches).toBe(1);
});
scenario(
  "fresh, corrupt objects, missing artifacts, changed settings and changed installation miss",
  function* () {
    const root = yield* fixture(typescript);
    const input = yield* inventory(root);
    const { store, bytes } = memory();
    let launches = 0;
    const run = () =>
      Effect.sync(() => {
        launches++;
        return output();
      });
    const sandbox = fake(run);
    const check = Effect.fnUntraced(function* (fresh = false, view = input, layer = sandbox) {
      const p = yield* open(view, layer, store, fresh);
      return yield* p.await(target(p, "tsc"));
    });
    const cold = yield* check();
    expect((yield* check()).hit).toBe(true);
    expect(launches).toBe(1);
    bytes.set(cold.object, new Uint8Array());
    expect((yield* check()).hit).toBe(false);
    if (!cold.receipt.stdout) throw new Error("Missing artifact");
    bytes.delete(cold.receipt.stdout.digest);
    expect((yield* check()).hit).toBe(false);
    expect((yield* check(true)).hit).toBe(false);
    expect((yield* check(false, input, fake(run, "b".repeat(64)))).hit).toBe(false);
    write(root, "tsconfig.json", '{"strict":true}');
    expect((yield* check(false, yield* inventory(root))).hit).toBe(false);
    expect(launches).toBe(6);
  },
);
test("coverage rejects duplicate, unknown and missing members regardless of order", () => {
  const row = (id: string) => ({ id, gaps: [], diagnostics: [] });
  const bad = coverage(["a", "b"], [row("a"), row("a"), row("c")]);
  expect(bad.gaps).toHaveLength(3);
  expect(bad.covered).toEqual([]);
  expect(coverage(["a", "b"], [row("b"), row("a")]).covered).toEqual(["a", "b"]);
});
scenario(
  "timeouts retain a complete diagnostic and redacted bounded artifacts without reuse",
  function* () {
    const input = yield* inventory(yield* fixture(typescript));
    const line = "a.ts(1,1): error TS1000: token=superprivate\n";
    const stdout = capture(line + "trailing", line.length);
    const sandbox = fake(() =>
      Effect.fail(new S.SandboxTimeoutError({ message: "timeout", stdout, stderr: capture("") })),
    );
    const cache = memory();
    const p = yield* open(input, sandbox, cache.store, false, {
      ...S.defaults,
      bytes: line.length,
    });
    const { receipt } = yield* p.await(target(p, "tsc"));
    expect(receipt.result).toBe("fail");
    expect(receipt.diagnostics).toHaveLength(1);
    expect(receipt.disposition).toBe("interrupted");
    expect(receipt.gaps.join()).toContain("timed out");
    expect(receipt.stdout).toMatchObject({ truncated: true, redacted: true, kept: line.length });
    expect(cache.index.size).toBe(0);
    for (const b of cache.bytes.values())
      expect(new TextDecoder().decode(b)).not.toContain("superprivate");
  },
);

scenario(
  "four independent native permits, drain waits for admitted jobs and seals new starts",
  function* () {
    const files: Record<string, string> = { "tenet.toml": config("typescript@1") };
    for (let i = 0; i < 6; i++) {
      files[i + "/tsconfig.json"] = "{}";
      files[i + "/a.ts"] = "export {}";
    }
    const full = yield* Deferred.make<void>(),
      release = yield* Deferred.make<void>();
    let active = 0,
      peak = 0,
      total = 0;
    const sandbox = fake(() =>
      Effect.gen(function* () {
        total++;
        peak = Math.max(peak, ++active);
        if (active === 4) yield* Deferred.succeed(full, undefined);
        yield* Deferred.await(release);
        active--;
        return output();
      }),
    );
    const p = yield* open(yield* inventory(yield* fixture(files)), sandbox);
    const compilers = p.menu.targets.filter((t) => t.tool === "tsc");
    expect(compilers).toHaveLength(6);
    for (const t of compilers) yield* p.start(t.id);
    yield* Deferred.await(full);
    const draining = yield* Effect.forkScoped(p.drain(), { startImmediately: true });
    expect(peak).toBe(4);
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(draining);
    expect(total).toBe(6);
    expect(peak).toBe(4);
    expect(active).toBe(0);
    expect(yield* Effect.flip(p.start(target(p, "oxlint")))).toBeInstanceOf(T.ToolValidationError);
  },
);

scenario("larger per-command memory limits reduce concurrent compiler admission", function* () {
  const files: Record<string, string> = { "tenet.toml": config("typescript@1") };
  for (let i = 0; i < 4; i++) {
    files[i + "/tsconfig.json"] = "{}";
    files[i + "/a.ts"] = "export {}";
  }
  let active = 0;
  let peak = 0;
  const sandbox = fake(() =>
    Effect.gen(function* () {
      peak = Math.max(peak, ++active);
      yield* Effect.yieldNow;
      active--;
      return output();
    }),
  );
  const limits = { ...S.defaults, memory: 2 * S.defaults.memory };
  const p = yield* open(
    yield* inventory(yield* fixture(files)),
    sandbox,
    memory().store,
    false,
    limits,
  );
  const compilers = p.menu.targets.filter((t) => t.tool === "tsc");
  yield* Effect.forEach(compilers, (t) => p.await(t.id), { concurrency: "unbounded" });
  expect(peak).toBe(2);
});
