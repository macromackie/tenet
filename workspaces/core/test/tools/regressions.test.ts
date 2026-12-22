import { expect, test } from "bun:test";
import { Effect, Tracer } from "effect";
import { openProject, selectSubjects } from "../../src/contracts/index.ts";
import { checks, standards } from "../../src/tools/catalog.ts";
import { allowances, comparison, regressions } from "../../src/tools/regressions.ts";
import { gitScenario, scenario } from "../fixture.ts";
import { check } from "../check/driver.ts";
import { config, fake, headProbe, inventory, open, output, receiptFor } from "./probe.ts";

const cycles = "universal@1#acyclic-components";

gitScenario("a comment edit leaves cycle discovery to the probe", function* (repo) {
  yield* repo.write("tenet.toml", config("universal@1"));
  yield* repo.write("a.ts", "export const a = 1");
  yield* repo.commit();
  yield* repo.write("a.ts", "export const a = 1 // unchanged");
  const spans = new Set<string>();
  const tracer = Tracer.make({
    span(options) {
      spans.add(options.name);
      return Tracer.nativeTracer.span(options);
    },
  });
  const input = yield* inventory(repo.root, "changed").pipe(Effect.withTracer(tracer));
  expect(spans).not.toContain("tenet.graph.adjacency");
  const receipt = yield* receiptFor(yield* open(input), cycles);
  expect(receipt.result).toBe("pass");
  yield* repo.write("a.ts", 'import "./missing"');
  const { project, receipt: incomplete } = yield* headProbe(repo.root, cycles);
  expect(incomplete.result).toBe("gap");
  expect(incomplete.gaps).toEqual((yield* project.head.graph.runtimeComponents(".")).gaps);
});

gitScenario("the cycle probe distinguishes inherited cycles from new groups", function* (repo) {
  yield* repo.write("tenet.toml", config("universal@1"));
  yield* repo.write("a.ts", 'import "./b"');
  yield* repo.write("b.ts", 'import "./a"');
  yield* repo.write("x.ts", 'import "./y.ts, z.ts"');
  yield* repo.write("y.ts, z.ts", 'import "./x"');
  yield* repo.commit();
  yield* repo.write("c.ts", 'import "./c"');
  yield* repo.write("d.ts", 'import "./e"');
  yield* repo.write("e.ts", 'import "./d"');
  yield* repo.write("x.ts", 'import "./y"');
  yield* repo.write("y.ts", 'import "./z"');
  yield* repo.write("z.ts", 'import "./x"');
  const { receipt } = yield* headProbe(repo.root, cycles);
  expect(receipt.inheritedDiagnostics).toMatchObject([
    { location: { path: "a.ts" }, observed: "Runtime import cycle involving a.ts, b.ts" },
  ]);
  expect(receipt.diagnostics).toMatchObject([
    { location: { path: "c.ts" }, observed: "Runtime import cycle involving c.ts" },
    { location: { path: "d.ts" }, observed: "Runtime import cycle involving d.ts, e.ts" },
    { location: { path: "x.ts" }, observed: "Runtime import cycle involving x.ts, y.ts, z.ts" },
  ]);
});

test("an unsatisfied compound demand consumes none of the old occurrences", () => {
  const take = allowances(["a", "b", "b"]);
  expect(take(["b", "a", "a"])).toBe("worsened");
  expect(take(["b", "b", "a"])).toBe("equivalent");
  expect(take(["b"])).toBe("absent");
});

const sandbox = fake(({ argv }) =>
  Effect.succeed(output(argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : "")),
);
const settings = '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}';
scenario(
  "an exact move transfers an occurrence, and a copy consumes no extra allowance",
  function* (repo) {
    const text = "export function save(a,b){}";
    yield* repo.git("init", "-q");
    yield* repo.write(".gitignore", ".tenet/\n");
    yield* repo.write("tenet.toml", config("typescript@2"));
    yield* repo.write("tsconfig.json", settings);
    yield* repo.write("a.ts", text);
    yield* repo.commit();
    yield* repo.git("mv", "a.ts", "b.ts");
    const run = () => check(repo.root, { calls: 0, sandbox, scope: "changed" });
    const moved = yield* run();
    expect(moved.findings).toMatchObject([{ status: "existing", blocking: false }]);
    expect(moved.findings[0]?.addedLine).toBeUndefined();
    yield* repo.commit();
    yield* repo.write("copy.ts", text);
    const copy = yield* run();
    expect(copy.findings.filter((f) => f.blocking)).toMatchObject([
      { status: "new", addedLine: 1, location: { path: "copy.ts" } },
    ]);
  },
);
scenario(
  "a split transfers each unchanged function occurrence once within its owner",
  function* (repo) {
    const save = "function save(a,b){\n  return a as User;\n}";
    const kept = "export function load(){const save = [1].map(x => x); return save}";
    yield* repo.git("init", "-q");
    yield* repo.write(".gitignore", ".tenet/\n");
    yield* repo.write("tenet.toml", config("typescript@2"));
    yield* repo.write("tsconfig.json", settings);
    yield* repo.write("app/package.json", '{"name":"app"}');
    yield* repo.write("other/package.json", '{"name":"other"}');
    yield* repo.write("app/plan.ts", kept + "\n" + save.replace("{\n", "{\n\n"));
    yield* repo.commit();
    const run = () => check(repo.root, { calls: 0, sandbox, scope: "changed" });
    yield* repo.write("app/plan.ts", kept);
    yield* repo.write("app/stage.ts", "export " + save);
    const split = yield* run();
    expect(split.findings).toMatchObject([
      { status: "existing", blocking: false },
      { status: "existing", blocking: false },
    ]);
    yield* repo.write("app/copy.ts", "export " + save);
    const copied = yield* run();
    expect(copied.findings.filter((f) => f.blocking)).toHaveLength(2);
    yield* repo.write("app/copy.ts", "export " + save.replace("a,b", "a,c"));
    yield* repo.write("app/stage.ts", "export " + save.replace("a,b", "a,b,c"));
    yield* repo.write("other/stage.ts", "export " + save);
    const changed = yield* run();
    const blocking = changed.findings.filter(
      (f) => f.blocking && f.code === "typescript@2#named-arguments",
    );
    expect(blocking.map((f) => f.subject).sort()).toEqual([
      "app/copy.ts",
      "app/stage.ts",
      "other/stage.ts",
    ]);
  },
);
scenario(
  "native diagnostics follow the frozen trigger and preserve multiplicity across warm and fresh checks",
  function* (repo) {
    yield* repo.git("init", "-q");
    yield* repo.write("tenet.toml", config("typescript@1"));
    yield* repo.write("tsconfig.json", settings);
    const source = "export const a=missing;";
    yield* repo.write("a.ts", source);
    yield* repo.commit();
    yield* repo.write("a.ts", "\n" + source);
    let runs = 0;
    const native = fake(({ argv }) => {
      if (argv[0] === "tsc") {
        const line = ++runs % 2 ? 2 : 1;
        return Effect.succeed(output("a.ts(" + line + ",1): error TS2304: Missing name", 2));
      }
      return Effect.succeed(
        output(argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : ""),
      );
    });
    const run = (fresh = false) =>
      check(repo.root, { scope: "changed", calls: 0, sandbox: native, fresh });
    for (const fresh of [false, false, true]) {
      const r = yield* run(fresh);
      expect(r.findings).toMatchObject([
        { status: "existing", blocking: false, comparison: { basis: "equivalent" } },
      ]);
      expect(r.exit, JSON.stringify(r.gaps)).toBe(0);
      expect(r.verification?.deterministicComplete).toBeTrue();
    }
    expect(runs).toBe(4);
    yield* repo.write("a.ts", "\nexport const b=missing;");
    expect((yield* run()).findings).toMatchObject([
      { status: "new", blocking: true, addedLine: 2 },
    ]);
  },
);

scenario(
  "a clean local rule never selects its baseline and ignores unrelated source edits",
  function* (repo) {
    yield* repo.git("init", "-q");
    yield* repo.write("tenet.toml", config("typescript@2"));
    yield* repo.write("a.ts", "export function saved(input:Input){}");
    yield* repo.commit();
    const builtin = checks.get("typescript@2#named-arguments");
    if (!builtin) throw Error("Missing check");
    const { rule, inspect, local } = builtin;
    const key = Effect.fnUntraced(function* () {
      const project = yield* openProject({ root: repo.root, base: null }, standards);
      const { members: subjects } = yield* selectSubjects(
        project,
        "head/head",
        rule,
        new Set(["a.ts"]),
      );
      const prior = yield* comparison({
        project,
        cell: "head/head",
        scope: "changed",
        rule,
        subjects,
        paired: false,
        local,
      });
      const select = () => Effect.die("Unnecessary baseline evaluation");
      const result = yield* regressions({
        view: project.head,
        subjects,
        rule,
        changes: [],
        inspect,
        comparison: { ...prior, select },
      });
      expect(result.covered).toEqual(["a.ts"]);
      return prior.key;
    });
    const first = yield* key();
    yield* repo.write("other.ts", "export {}");
    expect(yield* key()).toBe(first);
    yield* repo.write("a.ts", "export function saved(options:Options){}");
    expect(yield* key()).not.toBe(first);
  },
);
