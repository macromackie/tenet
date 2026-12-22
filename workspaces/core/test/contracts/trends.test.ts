import { fixture, effectTest, write, committed, commit } from "../fixture.ts";
import { expect, test } from "bun:test";
import { Effect, Tracer } from "effect";
import { chmodSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openProject } from "../../src/contracts/index.ts";
import { testTrends, maintenanceWarning } from "../../src/contracts/trends/trend-report.ts";
import { measureTrend } from "../../src/contracts/trends/churn.ts";
import * as git from "../../src/snapshot/index.ts";
import { SummaryFiles } from "../graph/summary-store.ts";
import { standards } from "../../src/tools/index.ts";
import { config } from "../tools/probe.ts";

const rows = (n: number) => "// line\n".repeat(n);

effectTest(
  "Cached Git windows preserve renames and nonproduction inputs across working edits",
  function* () {
    const root = yield* committed({
      "tenet.toml": config("universal@3"),
      "src/app.ts": rows(1000),
      "test/old.ts": rows(100),
      "test/remove.ts": rows(10),
    });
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
    const window = yield* git.captureHistory(project.revision);
    const store = new SummaryFiles(yield* fixture({}));
    const cached = Effect.provideService(git.DerivedSummaryStore, store);
    const result = yield* testTrends(project, window).pipe(cached);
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
    const suite = {
      suite: "test",
      filesAdded: 1,
      filesRenamed: 1,
      filesRemoved: 1,
      test: { added: 250, deleted: 10 },
      fixture: { added: 50 },
      snapshot: { added: 45 },
    };
    expect(result).toMatchObject({ drilldown: { window: "trailing", suites: [suite] } });
    yield* verifyReuse(root, window, store);
  },
);

const verifyReuse = Effect.fnUntraced(function* (
  root: string,
  history: git.ChangeWindow,
  store: SummaryFiles,
) {
  const [key] = store.writes;
  if (!key) throw new Error("Missing historical summary");
  write(root, "test/extra.ts", rows(261));
  const edited = yield* openProject({ root, base: null }, standards);
  const cached = Effect.provideService(git.DerivedSummaryStore, store);
  const warm = yield* testTrends(edited, history).pipe(cached);
  expect(warm).toEqual(yield* testTrends(edited, history));
  expect(warm.current.test.net).toBe(11);
  expect(store.writes).toHaveLength(1);
  expect(store.reads.at(-1)).toEqual(key);
  writeFileSync(store.file(key), "corrupt");
  expect(yield* testTrends(edited, history).pipe(cached)).toEqual(warm);
  expect(store.writes).toHaveLength(2);
  const partial = { ...history, partial: true, commits: [], gaps: ["shallow"] };
  const shallow = yield* testTrends(edited, partial).pipe(cached);
  expect(shallow.gaps).toContain("shallow");
  expect(shallow.trailing).toBeUndefined();
  expect(shallow.warning).toBeNull();
  expect(shallow).not.toHaveProperty("drilldown");
});

function trend(start: number, added: number, deleted: number, commits: number) {
  const files = (lines: number) =>
    new Map([
      ["test/a.ts", { group: "test" as const, lines }],
      ["src/main.ts", { group: "production" as const, lines: 1000 }],
    ]);
  const edits = [{ path: "test/a.ts", added, deleted }];
  return measureTrend(files(start), files(start + added - deleted), edits, commits);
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

effectTest(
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
    const result = yield* testTrends(project);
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
      const { test, production, story, fixture, snapshot } = window;
      for (const c of [test, production, story, fixture, snapshot])
        expect(c.end - c.start).toBe(c.added - c.deleted + c.transfersIn - c.transfersOut);
    }
  },
);

effectTest(
  "binary inputs and inconsistent churn suppress otherwise justified growth warnings",
  function* () {
    const root = yield* committed({ "src/app.ts": rows(100), "test/check.ts": rows(100) });
    write(root, "test/check.ts", rows(600));
    commit(root);
    const project = yield* openProject({ root, base: null }, standards);
    const history = yield* git.captureHistory(project.revision);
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
    write(root, "src/data.ts", "\0binary");
    write(root, "generated/data.ts", "\0binary");
    writeFileSync(join(root, "test/invalid.ts"), Uint8Array.of(255));
    const binary = yield* openProject({ root, base: null }, standards);
    const report = yield* testTrends(binary, history);
    expect(report.gaps).toEqual([
      "Binary or unreadable source src/data.ts",
      "Binary or unreadable source test/data.ts",
      "Binary or unreadable source test/invalid.ts",
    ]);
    expect(report).not.toHaveProperty("drilldown");
    expect(report).toMatchObject({
      partial: true,
      classificationComplete: false,
      warning: null,
    });
  },
);

effectTest(
  "generated role changes transfer unchanged lines even when neither endpoint is generated",
  function* () {
    const root = yield* committed({ "src/item.ts": rows(12), "test/empty.ts": "" });
    write(root, ".gitattributes", "src/item.ts linguist-generated\n");
    commit(root);
    write(root, "src/item.ts", rows(16));
    commit(root);
    rmSync(join(root, ".gitattributes"));
    commit(root);
    const project = yield* openProject({ root, base: null }, standards);
    const result = yield* testTrends(project, yield* git.captureHistory(project.revision));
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

effectTest(
  "shared blobs retain modes and snapshot identity while aliases stay out of churn",
  function* () {
    const root = yield* fixture({
      "src/app.ts": rows(12),
      "test/app.ts": rows(12),
      "test/fixtures/app.ts": rows(12),
      "pointer.txt": "src/app.ts",
    });
    chmodSync(join(root, "src/app.ts"), 0o644);
    symlinkSync("src/app.ts", join(root, "alias.ts"));
    symlinkSync("src", join(root, "alias"));
    const before = (yield* git.capture(root, null)).head;
    commit(root);
    const { base } = yield* git.capture(root, null);
    expect(base.id).toBe(before.id);
    expect(base.file("src/app.ts")?.mode).toBe("file");
    expect(base.file("test/app.ts")?.mode).toBe("executable");
    expect(base.file("alias.ts")?.mode).toBe("symlink");
    write(root, "src/app.ts", rows(15));
    commit(root);
    write(root, "test/app.ts", rows(15));
    commit(root);
    const project = yield* openProject({ root, base: null }, standards);
    let reads = 0;
    const tracer = Tracer.make({
      span(options) {
        if (options.name === "tenet.snapshot.bytes") reads++;
        return Tracer.nativeTracer.span(options);
      },
    });
    const report = yield* testTrends(project).pipe(Effect.withTracer(tracer));
    expect(report.partial).toBeFalse();
    expect(report.trailing).toMatchObject({
      production: { start: 12, end: 15, added: 3 },
      test: { start: 12, end: 15, added: 3 },
      fixture: { start: 12, end: 12 },
    });
    expect(reads).toBe(2);
  },
);

effectTest(
  "role checkpoints reclassify identical content across languages and generated headers",
  function* () {
    const same = "#[test]\nfn check() {}\n";
    const generated = "// @generated\n" + rows(2);
    const root = yield* committed({
      "src/a.ts": same,
      "src/b.rs": same,
      "src/c.ts": same,
      "test/ignore.ts": generated,
      "test/include.ts": generated,
    });
    write(root, "test/copy.ts", same);
    commit(root);
    const roles = '[roles]\ntest=["src/a.ts", "test/include.ts"]';
    write(root, "tenet.toml", config("universal@3") + roles);
    commit(root);
    write(root, "src/d.rs", same);
    commit(root);
    write(root, "src/e.ts", same);
    commit(root);
    const project = yield* openProject({ root, base: null }, standards);
    const report = yield* testTrends(project, yield* git.captureHistory(project.revision));
    expect(report.partial).toBeFalse();
    expect(report.trailing).toMatchObject({
      production: { start: 4, end: 4, transfersOut: 2, added: 2 },
      test: { start: 2, end: 11, transfersIn: 5, added: 4 },
    });
  },
);
