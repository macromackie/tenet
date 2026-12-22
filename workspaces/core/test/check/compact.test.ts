import { scoped } from "../fixture.ts";
import { test, expect } from "bun:test";
import { join } from "node:path";
import { writeFileSync, statSync } from "node:fs";
import { fixture, policyPath, policy } from "./driver.ts";
import { Roots } from "../../src/check/history/sealed-run.ts";
import { ChecklistDoc, parse } from "../../src/check/index.ts";
import { ChecklistPlan } from "../../src/contracts/index.ts";
import { openHistory } from "../../src/storage/index.ts";

test.concurrent("ignored generated input starts clean and its next frozen change reopens consumers", async () => {
  using repo = fixture((root) => {
    writeFileSync(
      join(root, "tenet.toml"),
      'version=1\n[pack]\nuse=["typescript@1","universal@1"]\n[policy]\nprofile="strict"\n[roles]\ngenerated=["types.ts"]\n',
    );
    writeFileSync(join(root, ".gitignore"), "types.ts\n");
    writeFileSync(join(root, "src/mail.ts"), "import '../types'");
    writeFileSync(join(root, "other.ts"), "import(variable)");
  });
  const input = join(repo.root, "types.ts");
  writeFileSync(input, "export type Key=string");
  const run = () => repo.run({ scope: "changed", calls: 0, unavailable: true });
  const clean = await run();
  expect(clean.exit).toBe(0);
  expect(clean.advisories).toContain("No changes against HEAD. Use --all for whole-tree coverage.");
  expect(clean.counts.unaffected).toBe(clean.rows.length);
  expect(clean.probes.launches + clean.spend.requests).toBe(0);
  writeFileSync(input, "export type Key=number");
  const changed = await run();
  expect(changed.rows.find((r) => r.id === "mail")?.state).toBe("inconclusive");
});

test.concurrent("250 unresolved claims share one governed set and seal a compact checklist without reusable claims", async () => {
  using repo = fixture((root) => {
    const extra = Array.from(
      Array.from({ length: 249 }).keys(),
      (i) => "\n## Rule " + i + " {#rule-" + i + "}\nKeep records.",
    );
    writeFileSync(join(root, policyPath), policy.replace("src/mail.ts", "src/**") + extra.join(""));
    for (let i = 0; i < 250; i++)
      writeFileSync(join(root, "src/service-" + i + ".ts"), "export const id=" + i);
  });
  const result = await repo.run({ calls: 0, unavailable: true });
  expect(result.gaps.filter((g) => g.claim)).toHaveLength(250);
  await scoped(function* () {
    const archive = yield* (yield* openHistory(repo.root)).read(result.run);
    const { seal } = archive;
    const doc = yield* parse(ChecklistDoc, yield* archive.get(seal.document));
    const plan = yield* parse(ChecklistPlan, yield* archive.get(seal.plan));
    const roots = yield* parse(Roots, yield* archive.get(seal.dependencyRoots));
    expect(roots.claims).toHaveLength(0);
    expect(plan.paths).toHaveLength(1);
    expect(plan.sets).toHaveLength(1);
    expect(doc.operations.length).toBeLessThan(10);
    const pack = join(repo.root, ".tenet/v2/runs", result.id, "objects.pack");
    expect(statSync(pack).size).toBeLessThan(150000);
  });
});
