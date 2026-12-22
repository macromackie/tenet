import {
  receiptFor,
  compilerProjects,
  capture,
  config,
  fake,
  inventory,
  memory,
  open,
  output,
  target,
  type Inventory,
} from "./probe.ts";
import { fixture, effectTest, write } from "../fixture.ts";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Deferred, Effect, Exit, Fiber } from "effect";
import * as C from "../../src/contracts/index.ts";
import * as T from "../../src/tools/index.ts";
import * as S from "../../src/sandbox/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { coverage } from "../../src/tools/coverage.ts";
import { inventory as sourceInventory, probeDigests } from "../../src/tools/implementation.ts";
import { header } from "../../src/tools/key.ts";
import { implementation } from "../../src/tools/catalog.ts";

function hashes(sources: Map<string, string>) {
  return [...sources]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, source]) => ({ path, hash: Bun.SHA256.hash(source, "hex") }));
}

test("a new unclassified tool changes the shared digest", () => {
  const prefix = "workspaces/core/src/tools/";
  const read = () => new Uint8Array();
  const original = sourceInventory([prefix + "native.ts"], read);
  const added = sourceInventory([prefix + "new.ts", prefix + "native.ts"], read);
  expect(added.shared).not.toBe(original.shared);
  expect(added.files).toEqual(original.files);
});

test("only implementations consuming a changed source lose their receipts", () => {
  const prefix = "workspaces/core/src/tools/";
  function invalidated(file: string) {
    const paths = [prefix + file];
    const before = sourceInventory(paths, () => new Uint8Array([1]));
    const after = sourceInventory(paths, () => new Uint8Array([2]));
    expect(after.shared).toBe(before.shared);
    const original = probeDigests(fingerprint(before.shared), before.files);
    const next = probeDigests(fingerprint(after.shared), after.files);
    return [...original.keys()].filter((name) => original.get(name) !== next.get(name)).sort();
  }
  expect(invalidated("universal/ceiling.ts")).toEqual(["universal"]);
  expect(invalidated("typescript/arguments.ts")).toEqual(["typescript"]);
  expect(invalidated("typescript/tsc.ts")).toEqual(["tsc"]);
  for (const file of ["embedded.ts", "occurrences.ts", "example-facts.ts"])
    expect(invalidated(file)).toEqual(["python", "rust", "typescript", "universal"]);
  for (const file of ["requirements.ts", "examples.ts"])
    expect(invalidated(file)).toEqual(["universal"]);
  expect(invalidated("native.ts")).toEqual([
    "cargo",
    "clippy",
    "oxfmt",
    "oxlint",
    "ruff",
    "rustfmt",
    "tsc",
    "ty",
  ]);
  const original = probeDigests(fingerprint("snapshot"), []);
  const next = probeDigests(fingerprint("new snapshot implementation"), []);
  for (const [family, value] of original) expect(next.get(family)).not.toBe(value);
});

test("probe headers bind the implementation for the selected adapter or pack", () => {
  const cwd = resolve(import.meta.dir, "../../src/tools");
  const paths = new Bun.Glob("**/*.ts").scanSync({ cwd });
  const sources = new Map([...paths].map((p) => [p, readFileSync(resolve(cwd, p), "utf8")]));
  const digests = probeDigests(implementation, hashes(sources));
  for (const adapter of [
    "oxfmt",
    "oxlint",
    "tsc",
    "declared",
    "typescript@2#named-arguments",
    "universal@1#file-ceiling",
  ]) {
    const family = adapter.split("@")[0] ?? adapter;
    const receipt = header(adapter, fingerprint("input"), S.defaults);
    expect(digests.get(family)).toBe(receipt.implementation);
    expect(receipt.implementation).not.toBe(implementation);
  }
});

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
effectTest("34 consumers share a compiler launch even when the first waiter cancels", function* () {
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
effectTest(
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
effectTest(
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
    const receipt = yield* receiptFor(p, "tsc");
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

effectTest(
  "four independent native permits, drain waits for admitted jobs and seals new starts",
  function* () {
    const files = compilerProjects(6);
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

effectTest("larger per-command memory limits reduce concurrent compiler admission", function* () {
  const files = compilerProjects(4);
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
