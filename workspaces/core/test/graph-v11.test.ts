import { expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import {
  analyzeComplexity,
  classifyFileRole,
  createGraph,
  detectLanguageManifests,
  readGeneratedPatterns,
  resolveTsConfig,
} from "../src/graph/index.ts";
import * as K from "../src/kernel/index.ts";
import { capture, overlay } from "../src/snapshot/index.ts";

const { base } = await Effect.runPromise(capture(import.meta.dir, null));
type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

function* project(files: Record<string, string>) {
  const rt = yield* K.createRuntime(null, 1);
  const changes = Object.entries(files).map(([path, text]) => ({ path, text }));
  const { head } = yield* overlay({ base, head: base, changes: [] }, changes);
  const graph = yield* createGraph(head, rt);
  const read: K.Reader = { get: (q, key) => Effect.map(rt.run(q, key), (trace) => trace.value) };
  return { graph, read, head };
}

check(
  "aliases and script scope use the declaring config through JSONC and ordered bases",
  function* () {
    const { graph, read, head } = yield* project({
      "settings/tsconfig.base.json": `{ // defaults
    "compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true,
    "baseUrl":"../lib","paths":{"alias/*":["src/*",]}, "types":["node"],},
    "include":["src/**/*"],}`,
      "settings/node.json": `{"extends":"./tsconfig.base",/* node */"compilerOptions":{"moduleDetection":"force"}}`,
      "app/strict.json": '{"compilerOptions":{"exactOptionalPropertyTypes":true,"strict":false}}',
      "app/tsconfig.json":
        '{"extends":["../settings/node.json","./strict"],"compilerOptions":{"types":[]},"files":[]}',
      "app/index.ts": "import 'alias/file'; import 'src/file'",
      "app/script.ts": "const x = 2",
      "lib/src/file.ts": "export {}",
    });
    const c = yield* resolveTsConfig(head, read, "app/tsconfig.json");
    expect(c).toMatchObject({
      compilerOptions: {
        strict: false,
        noUncheckedIndexedAccess: true,
        exactOptionalPropertyTypes: true,
        types: [],
      },
      include: ["src/**/*"],
      files: [],
      sources: {
        strict: "app/strict.json",
        types: "app/tsconfig.json",
        paths: "settings/tsconfig.base.json",
      },
      unresolvedExtends: [],
      gaps: [],
    });
    const result = yield* read.get(graph.imports, "app/index.ts");
    expect(result.gaps).toEqual([]);
    expect(result.value.map((e) => e.to)).toEqual(["lib/src/file.ts", "lib/src/file.ts"]);
    expect((yield* read.get(graph.facts, "app/script.ts")).gaps).toEqual([]);
  },
);

check(
  "local package configs resolve and missing, malformed and cyclic bases retain evidence",
  function* () {
    const { head, read, graph } = yield* project({
      "shared/package.json":
        '{"name":"@org/config","tsconfig":"base.json","exports":{"./node":"./node/config.json"}}',
      "shared/node/config.json": '{"compilerOptions":{"noImplicitOverride":true}}',
      "shared/base.json": '{"compilerOptions":{"paths":{"foo":["./foo"]}}}',
      "shared/foo.ts": "export {}",
      "app/tsconfig.json": '{"extends":["@org/config","@org/config/node"]}',
      "app/main.ts": "import 'foo'",
      "bad.json": '{"compilerOptions":{"strict":"true"}}',
      "tsconfig.json": '{"extends":["./a","./missing","./bad","@absent/base"]}',
      "a.json": '{"extends":"./tsconfig","compilerOptions":{"strict":true}}',
    });
    const result = yield* read.get(graph.imports, "app/main.ts");
    expect(result.gaps).toEqual([]);
    expect(result.value[0]?.to).toBe("shared/foo.ts");
    const app = yield* resolveTsConfig(head, read, "app/tsconfig.json");
    expect(app.compilerOptions.noImplicitOverride).toBe(true);
    expect(app.sources.noImplicitOverride).toBe("shared/node/config.json");
    const config = yield* resolveTsConfig(head, read, "tsconfig.json");
    expect(config.unresolvedExtends).toEqual(["@absent/base"]);
    expect(config.gaps.join()).toMatch(/cycl/iu);
    expect(config.gaps.join()).toContain("missing");
    expect(config.gaps.join()).toContain("bad.json");
  },
);

check("private hosts exclude child packages from local source ownership", function* () {
  const files = {
    "package.json": '{"private":true,"workspaces":["lib"],"devDependencies":{"tool":"*"}}',
    "lib/package.json":
      '{"private":true,"dependencies":{"a":"*"},"peerDependencies":{"b":"*"},"optionalDependencies":{"c":"*"},"devDependencies":{"d":"*"}}',
    "scripts/seal.ts": "export {}",
    "lint/types.d.ts": "declare const value: string",
    "lib/pnpm-workspace.yaml": "packages: []",
    "lib/src/index.ts": "export {}",
    "nested/package.json": '{"private":true}',
    "nested/pnpm-workspace.yaml": "packages: []",
  };
  const { graph, read } = yield* project(files);
  const result = yield* read.get(graph.packages, ".");
  expect(result.value.find((p) => p.root === ".")).toMatchObject({
    isPrivateHost: true,
    runtimeDependencies: [],
    devDependencies: ["tool"],
  });
  expect(result.value.find((p) => p.root === "nested")?.isPrivateHost).toBe(true);
  expect((yield* read.get(graph.owner, "lib/src/index.ts")).value).toMatchObject({
    isPrivateHost: false,
    runtimeDependencies: ["a", "b", "c"],
    devDependencies: ["d"],
    dependencies: ["a", "b", "c", "d"],
  });
});

check("generated provenance respects attribute scope, overrides and header comments", function* () {
  const { head, read } = yield* project({
    ".gitattributes":
      "out/** linguist-generated=true\n*.pb.ts generated\nout/manual.ts -linguist-generated",
    "pkg/.gitattributes": "spec/** linguist-generated",
  });
  const patterns = yield* readGeneratedPatterns(head, read);
  for (const path of ["out/a.ts", "pkg/spec/test.ts", "src/x.pb.ts", "a.gen.ts", "x.generated.ts"])
    expect(classifyFileRole(path, "", patterns)).toBe("generated");
  for (const path of ["out/manual.ts", "other/spec/a.ts"])
    expect(classifyFileRole(path, 'const msg="DO NOT EDIT"', patterns)).toBe("production");
  expect(classifyFileRole("x.test.ts", "/*\n * @generated\n */")).toBe("generated");
  expect(classifyFileRole("x.ts", "\n".repeat(10) + "// auto-generated")).toBe("production");
});

test("project roles and manifest roots do not infer languages from isolated sources", () => {
  const cases = [
    "spec.test.ts",
    "app/smoke/run.ts",
    "pkg/.storybook/main.ts",
    "ui.stories.tsx",
    "pkg/lint/a.js",
    "tooling/a.ts",
    "app/vite.config.mts",
    "env.d.ts",
    "src/module.ts",
  ];
  expect(cases.map((path) => classifyFileRole(path))).toEqual([
    "test",
    "test",
    "story",
    "story",
    "tooling",
    "tooling",
    "config",
    "config",
    "production",
  ]);
  expect(
    detectLanguageManifests([
      "package.json",
      "tsconfig.node.json",
      "x/setup.py",
      "x/requirements-dev.txt",
      "r/Cargo.toml",
      "z/go.mod",
      "demo/example.rs",
    ]),
  ).toEqual({ typescript: ["."], python: ["x"], rust: ["r"], go: ["z"] });
});

check(
  "curried helpers and Effect class bases retain calls without masking dynamic hazards",
  function* () {
    const { graph, read } = yield* project({
      "helper.ts": "export function wrap(){ return makeHandler() }",
      "app.ts": `import {Schema as S, Context, Data, Effect, ServiceMap} from 'effect';
import * as Schema from "effect/Schema";
import {wrap} from './helper';
import {factory} from 'pkg';
class A extends S.TaggedError<A>()('A',{}) {}
class B extends Schema.TaggedClass<B>()('B',{}) {}
class C extends S.Class<C>('C')({}) {}
class D extends Data.TaggedClass('D')() {}
class E extends Data.TaggedError('E')() {}
class F extends Context.Service<F>()('f') {}
class G extends ServiceMap.Service<G>()('g') {}
class H extends Effect.Service<H>()('h',{}) {}
function local(){return makeHandler()}
S.decodeUnknownSync(S.String)('x'); Effect.fn('trace')(()=>1); Effect.fnUntraced(()=>2)();
wrap()(); local()(); factory()(); (()=>{local()})();`,
      "risk.ts": `export function bad(key){eval(key)(); new Function(key); import(key); globalThis[key]()();}
class Bad extends globalThis[key]() {}`,
    });
    const clean = yield* read.get(graph.operations, "app.ts");
    expect(clean.gaps).toEqual([]);
    expect(clean.value?.calls.some((c) => c.targetPath === "helper.ts")).toBe(true);
    const risk = yield* read.get(graph.operations, "risk.ts");
    expect(risk.value?.operations.filter((o) => o.kind === "eval")).toHaveLength(2);
    expect(risk.gaps.join()).toMatch(/non-literal import/u);
    expect(risk.gaps.join()).toContain("dynamic callee");
    expect(risk.gaps.join()).toContain("dynamic superclass");
  },
);

check("each function owns only its own control flow and error handling", function* () {
  const source = `describe("x",()=>{ it("x", async ()=>{
  if (ready) { for(const item of items) await step(item) }
  await done()
}) })
export async function runAttempt(){
  try { await start() } catch(e) { return false }
  if(e.message.includes('busy') || /retry/.test(e.message)) await restart()
  return x ?? (y ? a : b)
}
class X { trace(){ try { work() } catch(e) { if(e instanceof Error) return false; throw e } } }
const clear = () => { try {} catch (e) { throw e } }`;
  const { graph, read } = yield* project({ "a.ts": source });
  const facts = (yield* read.get(graph.facts, "a.ts")).value;
  const scores = yield* analyzeComplexity("a.ts", source);
  expect(facts?.complexity).toEqual(scores);
  expect(scores).toMatchObject([
    { branches: 0, maxDepth: 0, weightedNesting: 0, awaits: 0 },
    { branches: 2, maxDepth: 2, weightedNesting: 3, awaits: 2, awaitsInBranches: 1 },
    {
      name: "runAttempt",
      line: 5,
      endLine: 9,
      lines: 5,
      branches: 5,
      maxDepth: 2,
      weightedNesting: 7,
      awaits: 2,
      awaitsInBranches: 1,
      broadCatches: 1,
      messageSwitches: 2,
    },
    { name: "trace", broadCatches: 0 },
    { name: "clear", broadCatches: 0 },
  ]);
  expect((yield* Effect.flip(analyzeComplexity("bad.ts", "function (")))._tag).toBe(
    "GraphParseError",
  );
});

check(
  "message checks in classifiers and catch guards are separate from unrelated fallbacks",
  function* () {
    const result = yield* analyzeComplexity(
      "errors.ts",
      `
    function classifyResourceMessage(normalized:string) {
      if(normalized.includes("missing"))return 1;
      return 0;
    }
    function read(){
      try { work() } catch (e) { return e.message ?? "unknown" }
      try { work() } catch (e) { if(e.code==="ENOENT") return null }
      try { work() } catch { return [] }
    }
    const handler=Effect.fn("handler")(function*(){import(path);});
  `,
    );
    expect(result).toMatchObject([
      { messageSwitches: 1 },
      { broadCatches: 2 },
      { name: "handler" },
    ]);
  },
);

check("standard lockfiles are generated metadata even for binary Bun locks", function* () {
  const locks = {
    "bun.lock": "{}",
    "ws/bun.lockb": "\0",
    "pnpm-lock.yaml": "",
    "package-lock.json": "{}",
    "yarn.lock": "",
    "crates/Cargo.lock": "",
    "uv.lock": "",
    "mise.lock": "",
  };
  const { graph, read } = yield* project({ ...locks, "notes.lock": "notes" });
  for (const path of Object.keys(locks)) {
    expect((yield* read.get(graph.role, path)).value).toEqual({
      role: "generated",
      source: "generated",
      reason: "Package manager lockfile",
    });
    expect(yield* read.get(graph.facts, path)).toEqual({ value: null, gaps: [] });
  }
  expect((yield* read.get(graph.facts, "notes.lock")).gaps.join()).toContain("unsupported");
});
