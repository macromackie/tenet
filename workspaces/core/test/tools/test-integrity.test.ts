import { committed, write, effectTest } from "../fixture.ts";
import { headProbe, config } from "./probe.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { curation } from "../../src/check/evidence/curation.ts";

const policy = config("universal@3");
const path = "test/recovery.test.ts";
const bindings = 'import {test as verify, expect as check} from "bun:test";\n';
const original = bindings + 'verify("restore",()=>check(recover()).toBe("ok"))';
const run = Effect.fnUntraced(function* (root: string) {
  const { receipt, project } = yield* headProbe(root, "universal@3#test-integrity");
  return { receipt, ...(yield* curation(project)) };
});

effectTest("only proven new runner controls and vacuous successes fail on adoption", function* () {
  const debt = 'verify.skip("old", assertTimeout);';
  const root = yield* committed({ [path]: original + ";" + debt });
  write(root, "tenet.toml", policy);
  write(
    root,
    path,
    bindings +
      [
        debt,
        'const alias=verify; alias.only("focused",assertTimeout);',
        'verify.skip("skipped",assertTimeout);',
        'xit("cli",assertTimeout);',
        'xdescribe("integration",suite);',
        'verify("restore",()=>{return;check(recover()).toBe("ok")});',
        'verify("empty",()=>{});',
        'verify("constant",()=>check(true).toBe(true));',
        'verify("caught",()=>{try{check(recover()).toBe("ok")}catch{}});',
        'function local(verify){verify.skip("ordinary method",run)}',
        'verify("custom",()=>assertTimeout());',
        'verify("rejects",()=>check(false).toBe(true));',
      ].join("\n"),
  );
  const { receipt, delta } = yield* run(root);
  expect(receipt.inheritedDiagnostics?.map((d) => d.location?.line)).toEqual([2]);
  expect(receipt.diagnostics.map((d) => d.location?.line)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  expect(delta.disabled.map((at) => at.line)).toEqual([3, 4, 5, 6]);
});

effectTest(
  "deletion preserves the base citation and frozen absence even on a clean head",
  function* () {
    const root = yield* committed({ "tenet.toml": policy, [path]: original });
    rmSync(join(root, path));
    const { receipt, delta } = yield* run(root);
    expect(receipt.result).toBe("pass");
    expect(delta.deleted).toMatchObject([{ at: { path, line: 2 }, absent: true, survivors: [] }]);
    expect(delta.lost).toMatchObject([
      { before: { matcher: "toBe" }, survivor: null, absent: true },
    ]);
  },
);

effectTest(
  "moves and consolidation preserve equivalent sites while tolerance and snapshots need review",
  function* () {
    const other = "test/duration.test.ts";
    const snap = "test/__snapshots__/recovery.snap";
    const root = yield* committed({
      "tenet.toml": policy,
      [path]: original,
      [other]:
        bindings +
        'verify("elapsed",()=>check(ms()).toBeCloseTo(3,5));verify("id",()=>check(id()).toEqual(2));',
      [snap]: "old",
    });
    rmSync(join(root, path));
    write(root, "test/new.test.ts", original);
    write(
      root,
      other,
      bindings + 'verify("elapsed",()=>{check(ms()).toBeCloseTo(3,1);check(id()).toEqual(2)})',
    );
    write(root, snap, "new");
    const { receipt, delta } = yield* run(root);
    expect(receipt.result).toBe("pass");
    expect(delta.moved).toMatchObject([{ before: { path }, after: { path: "test/new.test.ts" } }]);
    expect(delta.consolidated).toMatchObject([{ before: { path: other }, after: { path: other } }]);
    expect(delta.weakened).toMatchObject([{ before: { precision: 5 }, after: { precision: 1 } }]);
    expect(delta.snapshotsChanged).toEqual([snap]);
    write(root, "test/new.test.ts", original.replace('toBe("ok")', "toBeTruthy()"));
    const relaxed = yield* run(root);
    expect(relaxed.receipt.result).toBe("pass");
    expect(relaxed.delta.weakened.map((p) => p.after.matcher)).toContain("toBeTruthy");
  },
);

effectTest(
  "runner selection counts the union of shards and reports suppression or ambiguity",
  function* () {
    const file = "package.json";
    const manifest = (test: string) => JSON.stringify({ scripts: { test } });
    const root = yield* committed({
      "tenet.toml": policy,
      [path]: original,
      [file]: manifest("bun test"),
      "unit/a.test.ts": original,
    });
    write(root, file, manifest("bun test unit"));
    expect((yield* run(root)).receipt.diagnostics.map((d) => d.location?.path)).toEqual([path]);
    write(root, file, manifest("bun test unit && bun test test"));
    expect((yield* run(root)).receipt.result).toBe("pass");
    write(root, file, manifest("bun test --only || true"));
    expect((yield* run(root)).receipt.diagnostics).toHaveLength(2);
    write(root, file, manifest('bun test "$SUITE"'));
    expect((yield* run(root)).receipt.result).toBe("gap");
  },
);

effectTest(
  "test exclusion is independent of coverage filters and retries require review",
  function* () {
    const runner = "vitest.config.ts";
    const settings = (section: string) =>
      "export default defineConfig({test:{retry:2," + section + "}})";
    const root = yield* committed({
      "tenet.toml": policy,
      [path]: original.replace("bun:test", "vitest"),
    });
    write(root, runner, settings('coverage:{exclude:["test/**"]}'));
    const covered = yield* run(root);
    expect(covered.receipt.result).toBe("pass");
    expect(covered.delta.retries.map((at) => at.path)).toEqual([runner]);
    write(root, runner, settings('exclude:["test/**"]'));
    expect((yield* run(root)).receipt.diagnostics.map((d) => d.location?.path)).toEqual([path]);
    write(root, runner, settings("exclude:computed"));
    expect((yield* run(root)).receipt.result).toBe("gap");
  },
);
