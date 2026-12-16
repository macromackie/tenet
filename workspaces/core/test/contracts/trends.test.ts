import { expect, test } from "bun:test";
import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openProject } from "../../src/contracts/index.ts";
import { testTrends, measureTrend, maintenanceWarning } from "../../src/contracts/trends.ts";
import { captureHistory } from "../../src/snapshot/index.ts";
import { standards } from "../../src/tools/index.ts";
import { commit } from "../tools/declared.ts";
import { config, fixture, scenario, write } from "../tools/probe.ts";

const rows = (n: number) => "// line\n".repeat(n);

scenario(
  "Git windows count renames once and distinguish working changes and nonproduction inputs",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("universal@3"),
      "src/app.ts": rows(1000),
      "test/old.ts": rows(100),
      "test/remove.ts": rows(10),
    });
    commit(root);
    renameSync(join(root, "test/old.ts"), join(root, "test/new.ts"));
    rmSync(join(root, "test/remove.ts"));
    write(root, "test/extra.ts", rows(250));
    write(root, "src/app.ts", rows(1100));
    write(root, "test/fixtures/file.json", rows(50));
    write(root, "test/__snapshots__/one.snap", rows(45));
    write(root, "view.stories.ts", rows(30));
    write(root, "test/generated.ts", "// @generated\n" + rows(500));
    commit(root);
    write(root, "test/extra.ts", rows(254));
    const project = yield* openProject({ root, base: null }, standards);
    const window = yield* captureHistory(project.revision);
    const result = yield* testTrends(project, window);
    expect(result.current.test.net).toBe(4);
    expect(result.trailing).toMatchObject({
      commits: 1,
      filesAdded: 1,
      filesRemoved: 1,
      deletionRate: 0.5,
      consolidationRatio: 0.04,
      production: { start: 1000, end: 1100 },
      test: { added: 250, deleted: 10, net: 240 },
      fixture: { net: 50 },
      snapshot: { net: 45 },
      story: { net: 30 },
    });
    expect(result.warning).toBeTruthy();
    const shallow = yield* testTrends(project, {
      ...window,
      partial: true,
      commits: [],
      gaps: ["shallow"],
    });
    expect(shallow.gaps).toContain("shallow");
    expect(shallow.trailing).toBeUndefined();
    expect(shallow.warning).toBeNull();
  },
);

function trend(start: number, added: number, deleted: number, commits: number) {
  const files = (lines: number) =>
    new Map([
      ["test/a.ts", { group: "test" as const, lines }],
      ["src/main.ts", { group: "production" as const, lines: 1000 }],
    ]);
  return measureTrend(
    files(start),
    files(start + added - deleted),
    [{ path: "test/a.ts", added, deleted }],
    commits,
  );
}

test("one advisory distinguishes persistent growth from small changes and substantial consolidation", () => {
  const recent = trend(2000, 200, 0, 20);
  const trailing = trend(1000, 800, 50, 100);
  expect(recent.growthLead).toBeCloseTo(0.1);
  expect(maintenanceWarning(recent, recent, trailing)).toContain("both windows");
  expect(maintenanceWarning(trend(100, 199, 0, 20))).toBeNull();
  expect(maintenanceWarning(trend(100, 400, 100, 20))).toBeNull();
  const initial = trend(0, 600, 0, 20);
  expect(initial.growthLead).toBeNull();
  expect(maintenanceWarning(initial)).toBeNull();
  expect(trend(100, 0, 10, 20).consolidationRatio).toBeNull();
});
