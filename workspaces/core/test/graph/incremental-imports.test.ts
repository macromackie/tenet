import { expect } from "bun:test";
import { Effect, Tracer } from "effect";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openProject } from "../../src/contracts/index.ts";
import { DerivedSummaryStore } from "../../src/snapshot/index.ts";
import { committed, effectTest, fixture, write } from "../fixture.ts";
import { SummaryFiles } from "./summary-store.ts";

effectTest("resolved imports survive source edits and track resolver inputs", function* () {
  const root = yield* fixture({
    "a.ts": 'import "api"; import "pkg"; import "./extra"; import "./data.json";',
    "data.json": "{}",
    "b.ts": "export const b = 1;",
    "c.ts": "export const c = 1;",
    "package.json": '{"name":"pkg","exports":"./b.ts"}',
    "tsconfig.json": '{"extends":"./defaults"}',
    defaults: '{"compilerOptions":{"paths":{"api":["./b.ts"]}}}',
  });
  const files = new SummaryFiles(root);
  let hits = 0;
  const store = Object.assign(files, {
    observe(family: string, outcome: string) {
      if (family === "imports" && outcome === "hit") hits++;
    },
  });
  const query = Effect.fnUntraced(function* (fresh = false) {
    const { head } = yield* openProject({ root, base: null, fresh }, []).pipe(
      Effect.provideService(DerivedSummaryStore, store),
    );
    return yield* Effect.forEach(head.snapshot.glob("*.ts"), head.graph.imports);
  });
  const check = Effect.fnUntraced(function* (expected: number) {
    hits = 0;
    const warm = yield* query();
    expect(hits).toBe(expected);
    expect(warm).toEqual(yield* query(true));
  });
  yield* check(0);
  writeFileSync(join(root, "b.ts"), "export const b = 1; // comment");
  yield* check(2);
  writeFileSync(join(root, "extra.ts"), "export {}");
  yield* check(2);
  renameSync(join(root, "extra.ts"), join(root, "other.ts"));
  yield* check(3);
  rmSync(join(root, "c.ts"));
  yield* check(3);
  writeFileSync(join(root, "defaults"), '{"compilerOptions":{"paths":{"api":["./other"]}}}');
  yield* check(0);
  writeFileSync(join(root, "tsconfig.json"), "{}");
  yield* check(0);
  writeFileSync(join(root, "package.json"), '{"name":"pkg","exports":"./other.ts"}');
  yield* check(0);
  writeFileSync(join(root, "data.json"), "{");
  yield* check(2);
});

effectTest(
  "a generated candidate updates just its importers and preserves reverse order",
  function* () {
    const root = yield* committed({
      "tenet.toml":
        'version=1\n[pack]\nuse=[]\n[policy]\nprofile="strict"\n[roles]\ngenerated=["output.ts"]',
      ".gitignore": "output.ts",
      "a.ts": 'import "./output.js";',
      "b.ts": 'import "./output.js";',
      "output.js": "export default 1",
      "other.ts": 'import "./unrelated"',
    });
    const store = new SummaryFiles(root);
    let resolved = 0;
    const tracer = Tracer.make({
      span(options) {
        if (options.name === "tenet.graph.imports") resolved++;
        return Tracer.nativeTracer.span(options);
      },
    });
    const query = Effect.fnUntraced(function* (fresh = false) {
      const {
        head: { graph },
      } = yield* openProject({ root, base: null, fresh }, []).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      return [
        yield* graph.reverse("output.js"),
        yield* graph.reverse("output.ts"),
        yield* graph.imports("a.ts"),
        yield* graph.orderedComponents("."),
      ];
    });
    const original = yield* query();
    expect(original[0]?.value).toEqual(["a.ts", "b.ts"]);
    write(root, "output.ts", "export default 2");
    const actual = yield* query().pipe(Effect.withTracer(tracer));
    expect(resolved).toBe(3);
    expect(actual[0]?.value).toEqual([]);
    expect(actual).toEqual(yield* query(true));
    rmSync(join(root, "output.ts"));
    expect(yield* query()).toEqual(original);
  },
);

effectTest(
  "Python package membership and Rust macro edits invalidate warmed callers",
  function* () {
    const root = yield* fixture({
      "client.py": "import lib.missing",
      "src/lib.rs": "mod api; pub fn run(){api::call();}",
      "src/api.rs": "pub fn call() {}",
    });
    const store = new SummaryFiles(root);
    const query = Effect.fnUntraced(function* (fresh = false) {
      const {
        head: { graph },
      } = yield* openProject({ root, base: null, fresh }, []).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      return [
        yield* graph.reverse("src/api.rs"),
        yield* graph.imports("src/lib.rs"),
        yield* graph.imports("client.py"),
        yield* graph.components("."),
      ];
    });
    const before = yield* query();
    write(root, "lib/data.txt", "package");
    write(root, "src/api.rs", 'include!("generated.rs");');
    const after = yield* query();
    expect(after[1]).not.toEqual(before[1]);
    expect(after[2]).not.toEqual(before[2]);
    expect(after).toEqual(yield* query(true));
  },
);
