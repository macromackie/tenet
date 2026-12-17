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
    expectSuite(result);
    const shallow = yield* testTrends(project, {
      ...window,
      partial: true,
      commits: [],
      gaps: ["shallow"],
    });
    expect(shallow.gaps).toContain("shallow");
    expect(shallow.trailing).toBeUndefined();
    expect(shallow.warning).toBeNull();
    expect(shallow).not.toHaveProperty("drilldown");
  },
);

function expectSuite(result: unknown) {
  expect(result).toMatchObject({
    drilldown: {
      window: "trailing",
      suites: [
        {
          suite: "test",
          filesAdded: 1,
          filesRenamed: 1,
          filesRemoved: 1,
          test: { added: 250, deleted: 10 },
          fixture: { added: 50 },
          snapshot: { added: 45 },
        },
      ],
    },
  });
}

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

scenario(
  "intermediate edits, temporary tests and edited role transfers reconcile across rename chains",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("universal@3"),
      "src/app.ts": rows(100),
      "test/work-start.ts": "// work\n".repeat(124),
      "test/transfer.ts": "// retained\n".repeat(12),
    });
    const move = (from: string, to: string) => renameSync(join(root, from), join(root, to));
    commit(root);
    write(root, "test/stream-source-authority.test.ts", rows(273));
    write(root, "test/board-read-snapshot.test.ts", "// board\n".repeat(39));
    move("test/work-start.ts", "test/job-start.ts");
    write(root, "test/temp.ts", "// temporary\n".repeat(7));
    commit(root);
    move("test/stream-source-authority.test.ts", "test/intermediate.ts");
    move("test/board-read-snapshot.test.ts", "test/post-snapshot.test.ts");
    rmSync(join(root, "test/job-start.ts"));
    rmSync(join(root, "test/temp.ts"));
    commit(root);
    move("test/intermediate.ts", "test/isolated.test.ts");
    move("test/transfer.ts", "src/production.ts");
    write(root, "src/production.ts", "// retained\n".repeat(11) + "// new\n");
    commit(root);
    write(root, "tenet.toml", config("universal@3") + '[roles]\ntest=["src/app.ts"]');
    const project = yield* openProject({ root, base: null }, standards);
    const history = yield* captureHistory(project.revision);
    const result = yield* testTrends(project, history);
    expect(result.partial).toBeFalse();
    expect(result.trailing?.test).toMatchObject({
      net: 188 - 12,
      added: 273 + 39 + 7,
      deleted: 124 + 7 + 1,
      transfersOut: 11,
    });
    expect(result.trailing?.production).toMatchObject({ added: 1, deleted: 0, transfersIn: 11 });
    expect(result.current.production.transfersOut).toBe(100);
    expect(result.current.test.transfersIn).toBe(100);
    for (const window of [result.current, result.trailing, result.recent]) {
      if (!window) throw new Error("Missing window");
      for (const { start, end, added, deleted, transfersIn, transfersOut } of [
        window.test,
        window.production,
        window.story,
        window.fixture,
        window.snapshot,
      ])
        expect(end - start).toBe(added - deleted + transfersIn - transfersOut);
    }
  },
);

scenario(
  "binary inputs and inconsistent churn suppress otherwise justified growth warnings",
  function* () {
    const root = yield* fixture({ "src/app.ts": rows(100), "test/check.ts": rows(100) });
    commit(root);
    write(root, "test/check.ts", rows(600));
    commit(root);
    const project = yield* openProject({ root, base: null }, standards);
    const history = yield* captureHistory(project.revision);
    expect((yield* testTrends(project, history)).warning).toBeTruthy();
    const inconsistent = {
      ...history,
      commits: history.commits.map((c) => ({
        ...c,
        changes: c.changes.map((change) => ({ ...change, added: 0 })),
      })),
    };
    expect(yield* testTrends(project, inconsistent)).toMatchObject({
      partial: true,
      reconciliationComplete: false,
      warning: null,
    });
    write(root, "test/data.ts", "\0binary");
    const binary = yield* openProject({ root, base: null }, standards);
    expect(yield* testTrends(binary, history)).toMatchObject({
      partial: true,
      classificationComplete: false,
      warning: null,
    });
  },
);

scenario(
  "generated role changes transfer unchanged lines even when neither endpoint is generated",
  function* () {
    const root = yield* fixture({ "src/item.ts": rows(12), "test/empty.ts": "" });
    commit(root);
    write(root, ".gitattributes", "src/item.ts linguist-generated\n");
    commit(root);
    write(root, "src/item.ts", rows(16));
    commit(root);
    rmSync(join(root, ".gitattributes"));
    commit(root);
    const project = yield* openProject({ root, base: null }, standards);
    const result = yield* testTrends(project, yield* captureHistory(project.revision));
    expect(result.partial).toBeFalse();
    expect(result.trailing?.production).toMatchObject({
      net: 4,
      added: 0,
      deleted: 0,
      transfersIn: 16,
      transfersOut: 12,
    });
    expect(result.trailing?.test.start).toBe(0);
  },
);
