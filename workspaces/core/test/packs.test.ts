import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import { analyzers, standards, type PacksError } from "../src/packs/index.ts";
import { makeJsonlTracerLayer } from "../src/kernel/index.ts";
import { Effect, type Scope } from "effect";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const config =
  'version = 1\n[pack]\nuse = ["universal@1","typescript@1","python@1","rust@1"]\n[policy]\nprofile = "strict"';
const hazard =
  '\n[[hazard]]\nid="raw"\npath="src/unsafe/raw.ts"\nentry="src/api.ts"\nrule="eval"\nowner="team"\nreason="ffi"\nremoval="stable API"\n[hazard.tests]\ncontainment=["bun","test","contain"]\nfailure=["bun","test","failure"]';

const directory = () =>
  Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "tenet-packs-"))),
    (root) => Effect.promise(() => rm(root, { recursive: true, force: true })),
  );

const open = Effect.fnUntraced(function* (files: Record<string, string>) {
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return yield* C.openProject(
    { root: yield* directory(), base: null, cache: null, overlay },
    standards,
  );
});

function analysis(view: C.View): C.Analysis {
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(view.runtime.run(query, input), (trace) => trace.value);
  return { ...view, read: { get } };
}

const inspect = Effect.fnUntraced(function* (files: Record<string, string>) {
  const project = yield* open({ "tenet.toml": config, ...files });
  const { items } = yield* C.compile(project, "all", "mechanical");
  return (name: string, subject = "."): Effect.Effect<C.Observation, PacksError | string> => {
    const item = items.find(
      (o) => o.cell === "head/head" && o.clause.endsWith("#" + name) && o.subject === subject,
    );
    if (!item) return Effect.fail("Missing " + name + " on " + subject);
    return analyzers.inspect(analysis(project.head), item);
  };
});

const repo = resolve(import.meta.dir, "../../..");
const engineering = ".contracts/engineering/CONTRACT.md";
const src = "workspaces/core/src";

scenario("workspaces share each root tool configuration and skip empty targets", function* () {
  const project = yield* open({
    "tenet.toml": config,
    "package.json": '{"workspaces":["workspaces/*"]}',
    "tsconfig.json": "{}",
    ".oxfmtrc.json": "{}",
    ".oxlintrc.json": "{}",
    "workspaces/a/package.json": "{}",
    "workspaces/a/a.ts": "",
    "workspaces/b/package.json": "{}",
    "workspaces/b/b.tsx": "",
    "workspaces/web/package.json": "{}",
  });
  const { items } = yield* C.compile(project, "all", "mechanical");
  const tools = items.filter((o) => o.binding.kind === "native");
  expect(tools.map((o) => o.target)).toEqual([".", ".", "."]);
  for (const tool of tools) {
    const { argv, files } = yield* analyzers.plan(analysis(project.head), tool);
    expect(files).toContain("workspaces/web/package.json");
    expect(files).toContain("workspaces/a/a.ts");
    expect(argv).toContain(argv[0] === "tsc" ? "tsconfig.json" : "." + argv[0] + "rc.json");
    if (argv[0] !== "tsc") expect(argv).toContain("./workspaces/b/b.tsx");
  }
});

const cases = [
  'import("../snapshot/index.ts")',
  'import "../snapshot/index.ts"',
  'export * from "../snapshot/index.ts"',
  'import type {X} from "../snapshot/index.ts"',
  'import("./absent.ts")',
  'require("node:path")',
  "import(name)",
  "require(name)",
];
scenario(
  "resolved boundaries reject unsupported loaders, cycles and private aliases",
  function* () {
    const paths = {
      "@hidden": [src + "/kernel/private.ts"],
      "@allowed": [src + "/kernel/index.ts"],
      "@forbidden": [src + "/snapshot/index.ts"],
    };
    const files: Record<string, string> = {
      [engineering]: yield* Effect.promise(() => Bun.file(join(repo, engineering)).text()),
      "tsconfig.json": JSON.stringify({ compilerOptions: { paths } }),
      [src + "/kernel/index.ts"]: 'import "../snapshot/index.ts"',
      [src + "/kernel/private.ts"]: "export const raw=1",
      [src + "/snapshot/index.ts"]: 'import "../kernel/index.ts"',
      [src + "/graph/internal.ts"]: "",
      [src + "/extra/file.ts"]: "",
      [src + "/main.ts"]: 'import "./kernel/index.ts"',
    };
    const rejected = cases.map((code, i) => {
      const path = src + "/kernel/case" + i + ".ts";
      files[path] = code;
      return path;
    });
    files[src + "/snapshot/legal.ts"] = 'import "@allowed"';
    files[src + "/kernel/illegal.ts"] = 'import "@forbidden"';
    files[src + "/snapshot/private.ts"] = 'import "../kernel/private.ts"';
    files[src + "/snapshot/alias.ts"] = 'import "@hidden"';
    const result = yield* (yield* inspect(files))("module-dag");
    const failed = result.failures.map((d) => d.path);
    expect(failed).not.toContain(src + "/snapshot/legal.ts");
    for (const path of [
      ...rejected.slice(0, -2),
      src + "/kernel/illegal.ts",
      src + "/snapshot/private.ts",
      src + "/snapshot/alias.ts",
      src + "/main.ts",
      src + "/extra/file.ts",
      src + "/graph/index.ts",
    ])
      expect(failed).toContain(path);
    expect(result.failures.some((d) => d.message.includes("cycle"))).toBe(true);
    for (const path of rejected.slice(-2)) {
      expect(failed).not.toContain(path);
      expect(result.gap).toContain(path);
    }
  },
);

scenario("file and symbol ceilings count physical lines and exempt tests", function* () {
  const fn = (n: number) => "export function f(){\n" + "// comment\n".repeat(n - 2) + "}\n";
  const run = yield* inspect({
    "a.ts": fn(50) + "\n".repeat(250),
    "b.ts": fn(51) + "\n".repeat(250),
    "b.test.ts": fn(301),
    "c.ts": "const f=()=>{\n" + "\n".repeat(50) + "};const o={m(){\n" + "\n".repeat(50) + "}}",
  });
  for (const [name, suffix] of [
    ["file-ceiling", ""],
    ["function-ceiling", "#f"],
  ] as const) {
    expect((yield* run(name, "a.ts" + suffix)).failures).toHaveLength(0);
    expect((yield* run(name, "b.ts" + suffix)).failures).toHaveLength(1);
  }
  for (const symbol of ["c.ts#f", "c.ts#m"])
    expect((yield* run("function-ceiling", symbol)).failures).toHaveLength(1);
  expect(yield* Effect.flip(run("file-ceiling", "b.test.ts"))).toContain("Missing file-ceiling");
});

scenario("hazards require a marked implementation and one safe caller without leaks", function* () {
  const files = {
    "tenet.toml": config + hazard,
    "src/unsafe/raw.ts": "// ⚠ HAZARD\nexport const raw=()=>eval(1)",
    "src/api.ts": 'import {raw} from "./unsafe/raw.ts"; export const safe=()=>raw()',
  };
  const rule = "hazard-containment";
  expect(yield* (yield* inspect(files))(rule)).toMatchObject({ failures: [], gap: null });
  const run = yield* inspect({
    ...files,
    "src/unsafe/raw.ts": "export const raw=1",
    "src/api.ts": 'export * from "./unsafe/raw.ts"',
    "src/unsafe_/other.ts": "",
    "src/other.ts": 'import "./unsafe/raw.ts";import(name)',
  });
  const result = yield* run(rule);
  for (const word of ["marker", "re-export", "Unauthorized", "Undeclared"])
    expect(result.failures.some((d) => d.message.includes(word))).toBe(true);
  expect(result.gap).toContain("non-literal");
});

scenario("canonical examples need public exports inside the owner", function* () {
  const path = ".contracts/demo/CONTRACT.md";
  const policy =
    '---\nid: demo\nowner: core\nkind: package\ngoverns: ["src/**"]\nexample: src/demo.ts\n---\n## Example {#demo}';
  for (const prefix of ["export ", ""]) {
    const run = yield* inspect({ [path]: policy, "src/demo.ts": prefix + "const value=1" });
    expect((yield* run("canonical-examples", "demo")).failures.length).toBe(prefix ? 0 : 1);
  }
});

scenario("language checks and orphan checks reject unowned behavior", function* () {
  const run = yield* inspect({
    "package.json": "{}",
    "tsconfig.json": '{"compilerOptions":{"strict":true}}',
    "src/utils/foo.ts": "export const x=1",
    "src/index.ts": 'export * from "./utils/foo.ts"',
    "src/lib.rs": "unsafe fn f(){ unsafe {} }",
    "src/mod.py": "from other._internal import f",
    "other/_internal.py": "def f(): pass",
  });
  expect((yield* run("no-orphan-helpers")).failures).toHaveLength(1);
  expect((yield* run("unsafe-containment", "src/lib.rs")).failures).toHaveLength(2);
  expect((yield* run("strict-tsconfig", "package.json")).failures[0]?.message).toContain(
    "noUncheckedIndexedAccess",
  );
  expect((yield* run("explicit-exports", "src/index.ts")).failures).toHaveLength(1);
  expect((yield* run("package-boundaries", "src/mod.py")).failures).toHaveLength(1);
});

const rust =
  '{"reason":"compiler-message","message":{"message":"unused","level":"error","code":{"code":"unused"},"spans":[{"file_name":"lib.rs","line_start":3,"column_start":2,"is_primary":true}]}}';
const fixtures: Record<C.Tool, [string, string, string]> = {
  oxlint: [
    "--deny-warnings",
    "x.ts",
    '{"diagnostics":[{"filename":"x.ts","severity":"error","code":"no-unused-vars","message":"unused","labels":[{"span":{"line":1,"column":2}}]}]}',
  ],
  oxfmt: ["--list-different", "x.ts", "x.ts\n"],
  tsc: ["--noEmit", "x.ts", "x.ts(2,3): error TS2322: Type mismatch."],
  ruff: [
    "--no-fix",
    "x.py",
    '[{"filename":"x.py","location":{"row":1,"column":3},"code":"F401","message":"unused"}]',
  ],
  ty: ["concise", "x.py", "x.py:2:3: error[unresolved-reference] Name missing\nFound 1 diagnostic"],
  clippy: ["clippy", "lib.rs", rust],
  cargo: ["check", "lib.rs", rust],
  rustfmt: ["--check", "lib.rs", "lib.rs\n"],
};

scenario(
  "manifestless sources get check-only plans with diagnostic and gap coverage",
  function* () {
    const files = { "x.ts": "const x: string = 1", "x.py": "", "lib.rs": "" };
    const project = yield* open({ "tenet.toml": config, ...files });
    const { items } = yield* C.compile(project, "all", "mechanical");
    const native = items.filter((o) => o.binding.kind === "native");
    expect(native.map((o) => o.clause.split("#")[1]).sort()).toEqual(Object.keys(fixtures).sort());
    const names = new Set<string>();
    const tracer = makeJsonlTracerLayer((span) => names.add(span.name));
    for (const item of native) {
      if (item.binding.kind !== "native") return yield* Effect.fail("Expected native tool");
      const { tool } = item.binding;
      const [flag, path, stdout] = fixtures[tool];
      const plan = yield* analyzers.plan(analysis(project.head), item).pipe(Effect.provide(tracer));
      expect(plan.cwd).toBe(".");
      expect(plan.argv).toContain(flag);
      expect(plan.files).toContain(path);
      const batch = [item, { ...item, id: project.head.snapshot.id }];
      const results = yield* analyzers
        .decode(tool, { stdout, stderr: "", code: 1 }, batch)
        .pipe(Effect.provide(tracer));
      expect(results.map((r) => r.id)).toEqual(batch.map((o) => o.id));
      for (const r of results) expect(r).toMatchObject({ gap: null, failures: [{ path }] });
      const decode = Effect.fnUntraced(function* (stdout: string, code = 1) {
        return (yield* analyzers.decode(tool, { stdout, stderr: "", code }, [item]))[0];
      });
      if (["cargo", "oxlint"].includes(tool)) {
        const mixed = yield* decode(stdout + "\ninvalid");
        expect(mixed?.gap).toBeTruthy();
        expect(mixed).toMatchObject({ failures: [{ path }] });
      }
      if (tool === "oxlint") {
        const empty = yield* decode(
          'No files found to lint.\n{"diagnostics":[],"number_of_files":0}',
        );
        expect(empty).toMatchObject({
          gap: expect.stringContaining("No files found"),
          failures: [],
        });
      }
      expect((yield* decode("garbage", 0))?.gap).toBeTruthy();
      expect((yield* decode(""))?.gap).toBeTruthy();
    }
    expect(names.has("tenet.packs.plan")).toBe(true);
    expect(names.has("tenet.packs.decode")).toBe(true);
  },
);

scenario("component checks report strongly connected files", function* () {
  const run = yield* inspect({
    "a.ts": 'import "./b.ts"',
    "b.ts": 'import "./a.ts"',
    "self.ts": 'import "./self.ts"',
  });
  expect((yield* run("acyclic-components", '["self.ts"]')).failures).toHaveLength(1);
  const group = JSON.stringify(["a.ts", "b.ts"]);
  expect((yield* run("acyclic-components", group)).failures).toHaveLength(1);
});

scenario("FFI declarations remain unverified without a mechanical predicate", function* () {
  const run = yield* inspect({
    "tenet.toml": config + hazard.replace('rule="eval"', 'rule="ffi"'),
    "src/unsafe/raw.ts": "// ⚠ HAZARD\nexport const raw=()=>native.call()",
    "src/api.ts": 'import {raw} from "./unsafe/raw.ts"; export const safe=()=>raw()',
  });
  const result = yield* run("hazard-containment");
  expect(result.failures).toEqual([]);
  expect(result.gap).toMatch(/unverified.*ffi/i);
});
