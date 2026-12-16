import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { plan, selectSubjects } from "../../src/contracts/index.ts";
import { ProbeReceipt } from "../../src/tools/index.ts";
import { comparison, regressions } from "../../src/tools/regressions.ts";
import { commit } from "./declared.ts";
import { config, fake, fixture, inventory, open, output, scenario, write } from "./probe.ts";

const selection = config("universal@3", "typescript@2");

scenario(
  "adoption separates review from probes and downgrade retains both ancestors",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("universal@1"),
      "src/main.ts": "export {}",
    });
    commit(root);
    write(root, "tenet.toml", selection);
    const { project } = yield* inventory(root);
    const checklist = yield* plan(project);
    expect(checklist.rows).toHaveLength(33);
    expect(checklist.changes).toEqual([]);
    const probes = yield* open(
      { project, plan: checklist },
      fake(() => Effect.succeed(output())),
    );
    const added = checklist.claims.filter((c) => c.row.startsWith("universal@3#"));
    const judgments = added.filter((c) => c.binding.kind === "semantic");
    expect(judgments).toHaveLength(6);
    expect(added.filter((c) => c.cell === "head/base")).toHaveLength(8);
    const review = new Set(judgments.map((c) => c.id));
    expect(
      probes.menu.consumers.some((c) => review.has(c.claim) && c.use === "predicate"),
    ).toBeFalse();
    const targets = probes.menu.targets.filter((t) => t.tool.startsWith("universal@3#"));
    expect(targets).toHaveLength(10);
    const results = yield* Effect.forEach(targets, (target) => probes.await(target.id));
    expect(results.every(({ receipt }) => receipt.result === "pass")).toBeTrue();
    const receipt = results[0]?.receipt;
    if (!receipt) return yield* Effect.die("Missing regression receipt");
    const debt = { ...receipt, inheritedDiagnostics: [] };
    expect(Schema.is(ProbeReceipt)(debt)).toBeTrue();
    for (const adapter of ["universal@2#unknown", "universal@3#durable-tests"])
      expect(Schema.is(ProbeReceipt)({ ...debt, adapter })).toBeFalse();
    commit(root);
    write(root, "tenet.toml", config("universal@2", "typescript@2"));
    const downgrade = (yield* inventory(root)).plan;
    expect(downgrade.rows.filter((r) => r.removed)).toHaveLength(8);
    expect(downgrade.changes.map((c) => c.clause)).toEqual(["universal@3"]);
  },
);

scenario("a paired check can report a deletion with no absolute head diagnostics", function* () {
  const path = "src/check.test.ts";
  const root = yield* fixture({ [path]: "test('saved', verify)" });
  commit(root);
  rmSync(join(root, path));
  write(root, "tenet.toml", config("universal@3"));
  const { project } = yield* inventory(root);
  const view = project.head;
  const rule = view.policy.packs
    .flatMap((p) => p.rules)
    .find((r) => r.clause === "universal@3#test-integrity");
  if (!rule) return yield* Effect.die("Missing adopted test-integrity rule");
  const cell = "head/head";
  const { members: subjects } = yield* selectSubjects(project, cell, rule);
  const prior = yield* comparison({
    project,
    cell,
    subjects,
    rule,
    paired: true,
    scope: "changed",
  });
  const input = { view, subjects, rule, changes: [], inspect: () => Effect.void };
  const result = yield* regressions(input, prior, (head, { base }) =>
    Effect.sync(() => {
      if (base.policy.digest !== view.policy.digest) return;
      if (base.snapshot.file(path) && !head.ctx.snapshot.file(path))
        head.fail(path, "Lost check", "No remaining coverage");
    }),
  );
  expect(result.diagnostics.map((d) => d.location?.path)).toEqual([path]);
  const unavailable = yield* regressions(
    input,
    { ...prior, gaps: ["Missing base"] },
    () => Effect.void,
  );
  expect(unavailable.gaps).toContain("Missing base");
  expect(unavailable.covered).toEqual([]);
});
