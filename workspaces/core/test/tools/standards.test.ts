import { expect } from "bun:test";
import { Effect } from "effect";
import * as C from "../../src/contracts/index.ts";
import * as probe from "./probe.ts";
import { commit } from "./declared.ts";
const { config, fake, fixture, inventory, open, output, scenario, target, write } = probe;
const sizes = "universal@1#function-ceiling";
const universal = config("universal@1");
const contract =
  '---\nid: api\nkind: package\nowner: team\ngoverns: ["**/*.ts"]\n---\n## Size {#size}\nStay small.\n';
const sandbox = fake(() => Effect.succeed(output()));
function body(n: number) {
  return "export function run(){\n" + " // debt\n".repeat(n - 2) + "}\n";
}
scenario("strict file and function ceilings survive missing graph inputs", function* () {
  const root = yield* fixture({
    "tenet.toml": universal,
    "a.ts": body(50),
    "b.ts": body(51) + 'import "./absent"\n',
    "c.ts": "// example\n".repeat(300),
    "d.ts": "// extra\n".repeat(301),
  });
  const p = yield* open(yield* inventory(root), sandbox);
  const file = yield* p.await(target(p, "universal@1#file-ceiling"));
  const symbol = yield* p.await(target(p, sizes));
  expect(file.receipt.diagnostics.map((d) => d.location?.path)).toEqual(["d.ts"]);
  expect(symbol.receipt.diagnostics.map((d) => d.location?.path)).toEqual(["b.ts"]);
});
scenario("authorized 72-line seed reduced to 60 rejects 61, with no sibling debt", function* () {
  const root = yield* fixture({
    "tenet.toml": universal,
    "app/.contracts/size/CONTRACT.md": contract,
    "app/a.ts": body(72),
    "sibling/b.ts": body(61),
  });
  const seed = commit(root);
  const from = yield* C.effectiveRequirement(
    (yield* inventory(root)).project.head.policy,
    "api#size",
  );
  write(
    root,
    ".contracts/decisions.yaml",
    "decisions: []\nceiling_ratchet:\n  id: debt\n  owner: team\n  authority: api#size\n  from: " +
      from +
      "\n  seed: " +
      seed +
      "\n  rules: [" +
      sizes +
      "]\n  reason: Reduce debt",
  );
  write(root, "app/a.ts", body(60));
  commit(root);
  write(root, "tenet.toml", config("universal@2"));
  const check = Effect.fnUntraced(function* () {
    const p = yield* open(yield* inventory(root), sandbox);
    return (yield* p.await(target(p, sizes))).receipt.diagnostics;
  });
  expect((yield* check()).map((d) => d.location?.path)).toEqual(["sibling/b.ts"]);
  write(root, "app/a.ts", body(61));
  const failures = yield* check();
  expect(failures.find((d) => d.location?.path === "app/a.ts")?.observed).toContain("60-line");
  expect(failures.find((d) => d.location?.path === "sibling/b.ts")?.observed).toContain("50-line");
});
scenario(
  "a private type edge, runtime cycle, wildcard export and orphan helper are attributed",
  function* () {
    const table =
      "| Module | Root | Allowed dependencies |\n| --- | --- | --- |\n| a | src | none |\n| b | src | a |";
    const root = yield* fixture({
      "tenet.toml": config("universal@1", "typescript@1"),
      ".contracts/api/CONTRACT.md": contract + table,
      "src/a/index.ts": 'import "../b/index";export * from "./private"',
      "src/a/private.ts": "export type Secret=string",
      "src/b/index.ts":
        'import "../a/index";import type {Secret} from "../a/private";export type T=Secret',
      "src/b/utils/u.ts": "export const u=1",
    });
    const p = yield* open(yield* inventory(root), sandbox);
    const findings = Effect.fnUntraced(function* (tool: string) {
      return (yield* p.await(target(p, tool))).receipt.diagnostics
        .map((d) => d.observed)
        .join("\n");
    });
    expect(yield* findings("universal@1#module-dag")).toContain("Private import");
    expect(yield* findings("universal@1#acyclic-components")).toContain("Runtime import cycle");
    expect(yield* findings("typescript@1#explicit-exports")).toContain("Wildcard export");
    expect(yield* findings("universal@1#no-orphan-helpers")).toContain("Unowned directory");
  },
);
scenario("a shared ceiling receipt blocks only the example that exceeds the limit", function* () {
  const root = yield* fixture({
    "tenet.toml": universal,
    ".contracts/api/CONTRACT.md": nominate("a.ts"),
    "a.ts": body(50),
    "b.ts": body(51),
  });
  const example = Effect.fnUntraced(function* () {
    const p = yield* open(yield* inventory(root), sandbox);
    const id = target(p, canonical);
    expect(p.menu.targets.find((t) => t.id === id)?.dependsOn).toContain(target(p, sizes));
    expect(p.menu.targets.filter((t) => t.tool === sizes)).toHaveLength(1);
    const failures = (yield* p.await(target(p, sizes))).receipt.diagnostics;
    expect(failures.some((d) => d.location?.path === "b.ts")).toBeTrue();
    return (yield* p.await(id)).receipt;
  });
  const before = yield* example();
  expect(before).toMatchObject({ result: "pass", covered: ["api"] });
  write(root, "a.ts", body(51));
  const after = yield* example();
  expect(after.result).toBe("gap");
  expect(after.gaps.join()).toContain(sizes);
});
scenario(
  "unauthorized production loss fails and preserves the old strict measurement",
  function* () {
    const root = yield* fixture({
      "tenet.toml": universal,
      ".contracts/api/CONTRACT.md": contract,
      "a.ts": body(51),
    });
    commit(root);
    write(root, "tenet.toml", universal + '[roles]\ntest=["a.ts"]');
    const view = yield* inventory(root);
    const p = yield* open(view, sandbox);
    const receipts = yield* Effect.forEach(p.menu.targets, (t) => p.await(t.id));
    const failures = receipts.flatMap((r) => r.receipt.diagnostics);
    expect(failures.some((d) => d.subject === "roles")).toBe(true);
    expect(failures.some((d) => d.code === sizes)).toBe(true);
  },
);

scenario(
  "Rust unsafe diagnostics skip nested comments and preserve the real source position",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("rust@1"),
      "Cargo.toml": '[package]\nname="sample"\nversion="1.0.0"',
      "src/lib.rs": [
        "/* outer /* unsafe fn fake() {} */ */",
        "/* outer /* inner */ unsafe fn hidden() {} */",
        'const TEXT: &str = r##"unsafe fn quoted() {}"##;',
        "pub unsafe fn real<'a>(s: &'a str) { let ch = '/'; }",
      ].join("\r\n"),
    });
    const probes = yield* open(yield* inventory(root), sandbox);
    const { receipt } = yield* probes.await(target(probes, "rust@1#unsafe-containment"));
    expect(receipt.diagnostics.map((d) => d.location)).toEqual([
      expect.objectContaining({ path: "src/lib.rs", line: 4, column: 5 }),
    ]);
  },
);

const canonical = "universal@1#canonical-examples";
function nominate(path: string, id = "api") {
  const spec = `example: {path: ${path}, export: run, shape: function}`;
  return contract.replace("id: api\nkind: package", `id: ${id}\nkind: function\n${spec}`);
}
scenario("only resolved, reachable examples survive disjoint Rust and import gaps", function* () {
  const root = yield* fixture({
    "tenet.toml": config("universal@2"),
    ".contracts/api/CONTRACT.md": nominate("a.ts"),
    "main.ts": 'import {run} from "./a";run();',
    "a.ts": body(10),
    "unrelated.rs": "pub fn other() {}",
  });
  const probe = Effect.fnUntraced(function* () {
    const p = yield* open(yield* inventory(root), sandbox);
    const junk = yield* p.await(target(p, "universal@2#zero-junk"));
    expect(junk.receipt.gaps.join()).toContain("Unsupported zero-junk");
    return (yield* p.await(target(p, canonical))).receipt;
  });
  expect((yield* probe()).covered).toEqual(["api"]);
  write(root, "legacy.js", "export {};module.exports.legacy = true;");
  expect((yield* probe()).covered).toEqual(["api"]);
  write(root, "dynamic.ts", "export function load(name:string){return import(name)}");
  expect((yield* probe()).covered).toEqual(["api"]);
  write(root, "main.ts", "export {}");
  expect((yield* probe()).covered).toEqual([]);
  write(root, "main.ts", 'import {run} from "./a";run();');
  write(root, "a.ts", 'import "./dynamic";' + body(10));
  const gap = yield* probe();
  expect(gap.covered).toEqual([]);
  expect(gap.gaps.join()).toContain("dynamic.ts");
});

scenario("unavailable comparison history withholds otherwise covered nominations", function* () {
  const root = yield* fixture({
    "tenet.toml": config("universal@2"),
    ".contracts/api/CONTRACT.md": nominate("main.ts"),
    "main.ts": body(10),
    "package.json": '{"name":"app","exports":"./main.ts"}',
  });
  const { project } = yield* inventory(root);
  const incomplete = { ...project, comparisonGaps: ["Unavailable merge base"] };
  const p = yield* open({ project: incomplete, plan: yield* C.plan(incomplete) }, sandbox);
  const result = (yield* p.await(target(p, canonical))).receipt;
  expect(result.covered).toEqual([]);
  expect(result.gaps.join()).toContain("Unavailable merge base");
});

scenario("a shared native target attributes diagnostics only to the inspected file", function* () {
  const root = yield* fixture({
    "tenet.toml": config("universal@1", "typescript@2"),
    "tsconfig.json": '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
    ".contracts/api/CONTRACT.md": nominate("a.ts"),
    ".contracts/b/CONTRACT.md": nominate("b.ts", "b"),
    "a.ts": body(10),
    "b.ts": "export function run(a,b){}",
  });
  commit(root);
  write(root, "a.ts", body(11));
  const { project } = yield* inventory(root);
  const plan = yield* C.plan(project);
  const tools = fake(({ argv }) => {
    if (argv[0] === "oxlint")
      return Effect.succeed(output('{"diagnostics":[],"number_of_files":2}'));
    return Effect.succeed(
      argv[0] === "tsc" ? output("b.ts(1,1): error TS1234: broken", 2) : output(),
    );
  });
  const p = yield* open({ project, plan }, tools);
  const examples = p.menu.targets.filter((t) => t.tool === canonical);
  expect(examples).toHaveLength(2);
  for (const t of examples) {
    const { receipt } = yield* p.await(t.id);
    if (t.targets.includes("api")) expect(receipt.result, receipt.gaps.join()).toBe("pass");
    else {
      expect(receipt.covered).toEqual([]);
      expect(receipt.gaps.join()).toContain("named-arguments");
      expect(receipt.gaps.join()).toContain("tsc");
    }
  }
});

scenario("a green compiler result cannot certify a file excluded by its project", function* () {
  const root = yield* fixture({
    "tenet.toml": config("universal@1", "typescript@2"),
    "tsconfig.json":
      '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true},"exclude":["a.ts"]}',
    ".contracts/api/CONTRACT.md": nominate("a.ts"),
    "a.ts": body(10),
    "b.ts": body(10),
  });
  const tools = fake(({ argv }) =>
    Effect.succeed(output(argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":2}' : "")),
  );
  const p = yield* open(yield* inventory(root), tools);
  const { receipt } = yield* p.await(target(p, canonical));
  expect(receipt.covered).toEqual([]);
  expect(receipt.gaps.join()).toContain("tsc");
  write(root, "a.ts", "// @generated\n" + body(10));
  const generated = yield* open(yield* inventory(root), tools);
  const skipped = (yield* generated.await(target(generated, canonical))).receipt;
  expect(skipped.gaps.join()).toContain("Missing typescript@1#oxlint coverage for a.ts");
});

scenario("changed checks certify HEAD despite base gaps and disjoint package gaps", function* () {
  const app = "apps/platform/app.ts";
  const table = "| Package | Dependencies |\n|---|---|\n| platform | none |\n| web | none |";
  const root = yield* fixture({
    "tenet.toml": config("universal@2"),
    ".contracts/packages/CONTRACT.md": contract + table,
    "apps/platform/.contracts/run/CONTRACT.md": nominate("app.ts", "run"),
    "apps/platform/package.json": '{"name":"platform"}',
    "apps/platform/main.ts": 'import {run} from "./app"; run()',
    [app]: 'import "./missing";' + body(5),
    "apps/web/package.json": '{"name":"web"}',
    "apps/web/a/from.ts": 'import "../b/from"',
    "apps/web/b/from.ts": 'import "../a/end"',
    "apps/web/a/end.ts": "export {}",
    "apps/web/b/other.ts": "export {}",
  });
  commit(root);
  const hazard =
    '[[hazard]]\nid="sql"\nowner="web"\nrule="raw-sql"\nreason="legacy"\nremoval="replace"\n';
  const paths = 'path="apps/web/unsafe/db.ts"\nentry="apps/web/a/end.ts"\n';
  const tests = '[hazard.tests]\ncontainment=["bun","test.ts"]\nfailure=["bun","test.ts"]';
  write(root, "tenet.toml", config("universal@2") + hazard + paths + tests);
  const check = Effect.fnUntraced(function* (source: string) {
    write(root, app, source);
    const { project } = yield* inventory(root);
    const p = yield* open({ project, plan: yield* C.plan(project) }, sandbox);
    const id = target(p, canonical);
    const deps = p.menu.targets.find((t) => t.id === id)?.dependsOn ?? [];
    const results = yield* Effect.forEach(deps, (key) => p.await(key));
    const junk = results.find((r) => r.receipt.adapter === "universal@2#zero-junk");
    expect(junk?.receipt.gaps.join()).toContain("Base: apps/platform/app.ts");
    return (yield* p.await(id)).receipt;
  });
  const clean = yield* check(body(6));
  expect(clean.covered, clean.gaps.join()).toEqual(["run"]);
  write(root, "apps/platform/main.ts", "export {}");
  expect((yield* check(body(6))).gaps.join()).toContain("Unreachable production file");
  const gaps = (yield* check('import "../web/b/other";' + body(6))).gaps.join();
  expect(gaps).toContain("Unapproved hazard command sql/");
  expect(gaps).toContain("folder-dag");
  expect(gaps).toContain("No production entry for apps/web/package.json");
  expect(gaps).not.toContain("Base: ");
});
