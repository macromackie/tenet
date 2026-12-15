import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { Effect, type Scope } from "effect";
import * as C from "../src/contracts/index.ts";
import { analyzers, planSync, selectStandards, standards, syncNotes } from "../src/packs/index.ts";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const config = 'version=1\n[pack]\nuse=["universal@1","typescript@1"]\n[policy]\nprofile="strict"';
const contract = ".contracts/design/CONTRACT.md";
function policy(body: string, governs = ["src/**"]) {
  return `---
id: design
owner: team
kind: package
governs: ${JSON.stringify(governs)}
---
## Design {#layers}
${body}`;
}

function open(files: Record<string, string>) {
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return C.openProject(
    { root, base: null, cache: null, headOnly: true, allowLegacy: true, overlay },
    standards,
  );
}

const inspect = Effect.fnUntraced(function* (
  files: Record<string, string>,
  mode: "mechanical" | "reshape" = "mechanical",
) {
  const project = yield* open({ "tenet.toml": config, ...files });
  const { head } = project;
  const { items } = yield* C.compile(project, "all", mode);
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(head.runtime.run(query, input), (t) => t.value);
  return (rule: string, subject = ".") => {
    const item = items.find(
      (o) => o.cell === "head/head" && o.clause.endsWith("#" + rule) && o.subject === subject,
    );
    if (!item) return Effect.fail("Missing " + rule + " on " + subject);
    return analyzers.inspect({ ...head, read: { get } }, item);
  };
});

const clean = { failures: [], gap: null };
const host = '{"private":true,"workspaces":["packages/*"]}';
const inherited = {
  "package.json": host,
  "scripts/setup.ts": "",
  "tsconfig.base.json": '{"compilerOptions":{"strict":true}}',
  "tsconfig.lane.json":
    '{"extends":"./tsconfig.base","compilerOptions":{"noUncheckedIndexedAccess":true}}',
  "packages/a/package.json": '{"name":"a"}',
  "packages/a/tsconfig.json": '{"extends":"../../tsconfig.lane.json"}',
  "packages/a/index.ts": "export const a=1",
};

scenario("sync and checks exempt private hosts and resolve flags", function* () {
  expect((yield* planSync((yield* open(inherited)).head)).conflicts).toEqual([]);
  const run = yield* inspect(inherited);
  for (const manifest of ["package.json", "packages/a/package.json"])
    expect(yield* run("strict-tsconfig", manifest)).toMatchObject(clean);
  const broken = {
    ...inherited,
    "tsconfig.base.json": '{"compilerOptions":{"strict":false}}',
    ".config/tsconfig.json": '{"compilerOptions":{"strict":true}}',
    ".config/tool.mts": "",
    "packages/b/package.json": "{}",
    "packages/b/index.ts": "export {}",
  };
  const issues = (yield* planSync((yield* open(broken)).head)).conflicts;
  expect(issues).toHaveLength(3);
  expect(issues.join()).toContain("packages/b/package.json");
  const check = yield* inspect(broken);
  expect(
    (yield* check("strict-tsconfig", "packages/a/package.json")).failures[0]?.message,
  ).toContain("tsconfig.base.json");
  expect((yield* check("strict-tsconfig", ".config/tsconfig.json")).failures[0]?.message).toContain(
    "noUncheckedIndexedAccess",
  );
});

scenario("unresolved inheritance stays unverified", function* () {
  const run = yield* inspect({ "tsconfig.json": '{"extends":"./missing"}', "a.ts": "" });
  expect(yield* run("strict-tsconfig", "tsconfig.json")).toMatchObject({
    failures: [],
    gap: expect.stringContaining("missing"),
  });
});

scenario("sync selects owned languages and projects legacy metadata", function* () {
  const files = {
    ...inherited,
    "smoke/app.py": "",
    "bridge.rs": "",
    "go.mod": "module demo",
    ".tenet.lock": "",
    [contract]: "---\nname: function-size\npaths: src/**\n---\n## Local adaptations\n",
    ".contracts/design/checks/run.ts": "",
    ".contracts/old/CONTRACT.md": "---\nname: contract-maintenance\n---\nOld",
    "packages/a/.contracts/domain/CONTRACT.md": "---\nname: domain\n---\nDomain",
  };
  const { head } = yield* open(files);
  const plan = yield* planSync(head);
  expect(plan.selected).toEqual(yield* selectStandards(head));
  expect(plan.selected.map((p) => p.id)).toEqual(["universal@1", "typescript@1"]);
  expect(plan.unsupported).toEqual(["go"]);
  expect(plan.legacy).toMatchObject({
    count: 3,
    locks: [".tenet.lock"],
    packCovered: 0,
    localProduct: 3,
    obsolete: 0,
  });
  expect(plan.legacy?.contracts.find((c) => c.path === contract)).toEqual({
    path: contract,
    scopeRoot: ".",
    legacyName: "function-size",
    candidate_overlaps: [],
    proposedId: "function-size",
    proposedKind: "package",
    proposedGoverns: ["src/**"],
    hasLocalAdaptations: true,
    hasChecks: true,
  });
  const single = yield* open({ "go.mod": "", "index.ts": "", ".tenet.lock": "" });
  const go = yield* planSync(single.head);
  expect(syncNotes(go)).toEqual([
    "1 asset provenance lock file.",
    "Unsupported language: go · 1 root.",
    "1 standalone file in 1 directory.",
  ]);
  expect(go.selected.map((p) => p.id)).toEqual(["universal@1"]);
  expect(go.legacy).toBeUndefined();
});

scenario("a missing topology leaves multiple packages or module entries uncovered", function* () {
  const one = { "a/package.json": "{}", "a/index.ts": "" };
  expect(yield* (yield* inspect(one))("module-dag")).toMatchObject(clean);
  const single = yield* inspect({ "src/index.ts": "", "src/api/index.ts": "" });
  expect(yield* single("module-dag")).toMatchObject(clean);
  for (const files of [
    { ...one, "b/package.json": "{}" },
    { "src/a/index.ts": "", "src/b/index.ts": "" },
    { "src/a/load.ts": "", "src/b/store.ts": "" },
  ]) {
    expect((yield* (yield* inspect(files))("module-dag")).gap).toBe(
      "No module or package topology table declared for multi-package repository",
    );
  }
});

scenario("module imports cross roots without imposing a CLI bootstrap", function* () {
  const files = {
    [contract]: policy(`| Module | Root | Allowed dependencies |
| --- | --- | --- |
| a | lib | none |
| b | app | a |`),
    "lib/a/index.ts": "export const a=1",
    "app/b/index.ts": 'import "../../lib/a/index.ts"',
    "app/main.ts": 'import "./b/index.ts"',
  };
  expect(yield* (yield* inspect(files))("module-dag")).toMatchObject(clean);
  const run = yield* inspect({ ...files, "lib/a/index.ts": 'import "../../app/b/index.ts"' });
  expect((yield* run("module-dag")).failures.map((d) => d.message).join()).toContain("cycle");
});

const packages = {
  [contract]: policy(
    `| Package | Lane | Layer | Allowed dependencies | Allowed consumers |
| --- | --- | --- | --- | --- |
| @m/p | shared | 0 | none | @m/api |
| @m/api | worker | 1 | p | none |`,
    ["packages/**", "apps/**"],
  ),
  "packages/shared/p/package.json": '{"name":"@m/p"}',
  "packages/shared/p/src/index.ts": "export const x=1",
  "apps/api/package.json": '{"name":"@m/api","dependencies":{"@m/p":"workspace:*"}}',
  "apps/api/src/main.ts": 'import "@m/p"',
};
scenario("package rules check manifest and import edges", function* () {
  expect(yield* (yield* inspect(packages))("module-dag")).toMatchObject(clean);
  for (const bad of [
    "shared | 0 | none | none",
    "shared | 2 | none | @m/api",
    "browser | 0 | none | @m/api",
  ]) {
    const run = yield* inspect({
      ...packages,
      [contract]: packages[contract].replace("shared | 0 | none | @m/api", bad),
      "apps/api/src/main.ts": "",
    });
    expect((yield* run("module-dag")).failures[0]?.path).toBe("apps/api/package.json");
  }
  const run = yield* inspect({
    ...packages,
    "packages/shared/p/src/index.ts": 'import "../../../../apps/api/src/main.ts"',
  });
  expect((yield* run("module-dag")).failures.map((d) => d.message).join()).toContain(
    "Undeclared dependency",
  );
});

const big = "export function f(){\n" + "// line\n".repeat(301) + "}\n";
scenario("both ceiling checks and reshape exempt nonproduction sources", function* () {
  const exempt = [
    "a.test.ts",
    "x.stories.ts",
    ".config/run.mts",
    ".github/x.ts",
    ".dependency-cruiser.cjs",
    "src/data.ts",
    "generated/x.ts",
  ];
  const files = {
    ...Object.fromEntries(exempt.map((path) => [path, big])),
    ".gitattributes": "src/data.ts linguist-generated",
    "src/a.ts": big,
  };
  const project = yield* open({ "tenet.toml": config, ...files });
  const { items } = yield* C.compile(project, "all", "mechanical");
  const sizes = items.filter((i) => i.clause.endsWith("-ceiling"));
  expect(new Set(sizes.map((i) => i.target))).toEqual(new Set(["src/a.ts"]));
  const preview = yield* inspect(files, "reshape");
  expect((yield* preview("reshape-ceilings")).failures.map((d) => d.path)).toEqual([
    "src/a.ts",
    "src/a.ts",
  ]);
});

scenario("orphan exemptions stop at package and config boundaries", function* () {
  const run = yield* inspect({
    "packages/shared/a/package.json": "{}",
    "packages/shared/a/index.ts": "",
    "packages/shared/a/src/utils/u.ts": "",
    "src/common/a.ts": "",
    "test/utils/a.ts": "",
    "src/types/x.ts": "",
    "src/shared/schema.ts": "",
    "libs/a/types/schema.ts": "",
    "lint/types/z.ts": "",
    "code/utils/x.ts": "",
    "code/types/y.ts": "",
    "tsconfig.json": JSON.stringify({
      compilerOptions: { typeRoots: ["src/types"], types: ["./code/types"] },
      files: ["code/utils/x.ts"],
      include: ["src/**", "src/shared/**/*.ts", "libs/*/types/**/*.ts"],
    }),
  });
  expect((yield* run("no-orphan-helpers")).failures.map((d) => d.path).sort()).toEqual([
    "packages/shared/a/src/utils/u.ts",
    "src/common/a.ts",
  ]);
});

scenario("docs-only scopes receive stale glob advice without code nominations", function* () {
  const run = yield* inspect(
    {
      [contract]: policy("", ["docs/**", "moved/**"]),
      "docs/a.md": "docs",
      "test/a.ts": "",
      "package.json": "{}",
    },
    "reshape",
  );
  expect((yield* run("reshape-examples")).support).toMatchObject({
    advisories: [
      { mechanism: "stale-scope", subject: contract, summary: expect.stringContaining("moved/**") },
    ],
  });
  const docs = yield* inspect({ "README.md": "docs" }, "reshape");
  expect((yield* docs("reshape-examples")).support).toMatchObject({ advisories: [] });
});

scenario("short risky functions receive ranked advice", function* () {
  const deep = "export function deep(x){if(x) if(x) if(x) if(x) if(x) return 1}";
  const run = yield* inspect(
    {
      "a.ts": "export function load(){try { work() } catch { return false }}\n" + deep,
      "b.ts": 'export function route(error){if(error.message.includes("oops")) return 1}',
      "c.ts": "export function many(x){" + "if(x) {if(x) work()}".repeat(6) + "}",
      "b.test.ts": deep,
    },
    "reshape",
  );
  const result = yield* run("reshape-ceilings");
  expect(result).toMatchObject(clean);
  const support = JSON.stringify(result.support);
  for (const name of ["load", "route", "branches", "depth", "await", "catch", "a.ts:2"])
    expect(support).toContain(name);
  expect(support).not.toContain("b.test.ts");
  expect(support).toMatch(/many.*deep/u);
});
