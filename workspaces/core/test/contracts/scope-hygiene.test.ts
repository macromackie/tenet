import { readFileSync } from "node:fs";
import { graphOf } from "../graph/fixture.ts";
import { committed, fixture, effectTest, write } from "../fixture.ts";
import { inspectLegacy } from "../../src/contracts/policy/legacy-policy.ts";
import { ContractConfigError, ContractValidationError } from "../../src/contracts/policy/errors.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { status } from "../../src/cli/status.ts";
import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { config } from "../tools/probe.ts";

function document(id: string, governs: string[]) {
  return [
    "---",
    "id: " + id,
    "kind: machine",
    "owner: team",
    "governs: " + JSON.stringify(governs),
    "---",
    "## Verify {#verify}",
    "Verify coverage.",
  ].join("\n");
}

effectTest(
  "direct pressure includes uncovered production and distinguishes equivalent scopes",
  function* () {
    const local = document("local", ["!src/skip.ts", "src/**", "src/a.ts"]);
    const global = document("global", ["app/src/a.ts"]);
    const root = yield* fixture({
      "tenet.toml": config("typescript@2"),
      ".contracts/global/CONTRACT.md": global,
      "app/.contracts/local/CONTRACT.md": local,
      "app/.contracts/empty/CONTRACT.md": document("empty", ["docs/**", "!unused/**"]),
      "app/src/a.ts": "export {}",
      "app/src/skip.ts": "export {}",
      "app/test/a.ts": "export {}",
      "app/gen.ts": "// @generated\nexport {}",
    });
    const { report } = yield* status(root, "app/src/a.ts");
    const view = yield* C.openPreview(root, standards);
    const { pressure, empty_scopes, unmatched_includes, ineffective_exclusions } =
      yield* C.health(view);
    expect(empty_scopes).toEqual(["empty"]);
    expect(unmatched_includes.map((m) => m.glob)).toEqual(["docs/**"]);
    expect(ineffective_exclusions.map((m) => m.glob)).toEqual(["!unused/**"]);
    const words = (global + "\n" + local).split(/\s+/u).length;
    expect(report.guide?.policyWeight).toMatchObject({
      owner: "team",
      path: "app/src/a.ts",
      words,
      contracts: 2,
    });
    expect(pressure).toMatchObject({
      contractsPerFile: { files: 2, median: 1, p95: 2, max: 2 },
      wordsPerFile: { files: 2, median: words / 2, p95: words, max: words },
      uncovered: 1,
      identicalScopes: [
        {
          contracts: ["global", "local"],
          files: 1,
          samePatterns: false,
          productionExposure: words,
          productionFiles: 1,
          duplicateClauses: [["global#verify", "local#verify"]],
        },
      ],
      heaviestFiles: [{ path: "app/src/a.ts", words, contracts: 2 }],
      contributors: [
        { contract: "global", productionExposure: global.split(/\s+/u).length },
        { contract: "local", exposureShare: 0.5 },
        { contract: "empty", exposureShare: 0 },
      ],
    });
  },
);

effectTest(
  "pressure distinguishes missing commands, dynamic registries and changed checker imports",
  function* () {
    const path = ".contracts/app/CONTRACT.md";
    const contract = document("app", ["src/**"]).replace(
      "owner: team",
      "owner: team\nchecks: {verify: 'bun checks/run.ts'}",
    );
    const root = yield* committed({
      [path]:
        contract +
        "\nEnforced by `mise run lint`.\nast-grep `bindings` detects drift.\nPreviously checked by `npm run old`.",
      "checks/run.ts": "import { run } from './helper'; run()",
      "checks/helper.ts": "export function run() {}",
      "checks/registry.ts": "export const registry={rules:discover()}",
    });
    write(root, "checks/helper.ts", "export function run() { return false }");
    const { head } = yield* C.openProject({ root, base: null }, []);
    const { pressure } = yield* C.health(head);
    expect(pressure.bindings).toEqual([
      { contract: "app", line: 8, target: "bun checks/run.ts", reason: "changed" },
      { contract: "app", line: 10, target: "mise run lint", reason: "missing" },
      { contract: "app", line: 11, target: "bindings", reason: "unresolved" },
    ]);
    write(root, path, contract.replace("checks/run.ts", "checks/missing.ts"));
    expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(ContractValidationError);
  },
);

effectTest("legacy config is inspectable for migration but cannot grant coverage", function* () {
  const root = yield* fixture({});
  write(root, "tenet.toml", "[budget]\nusd=0\n[pack]\nuse=[]");
  write(
    root,
    ".contracts/old/CONTRACT.md",
    "---\nname: Old\npaths: src/**\n---\n# Old\n## Rules\nKeep",
  );
  const view = yield* C.openPreview(root, []);
  expect(C.health(view.policy, view.snapshot.glob("**/*")).legacy_config).toContain("budget");
  expect((yield* inspectLegacy(view)).contracts).toHaveLength(1);
  expect(view.policy.contracts).toEqual([]);
  expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
    ContractConfigError,
  );
});
effectTest(
  "scope exclusions are order independent and conflicting roles fail discovery",
  function* () {
    const root = yield* fixture({});
    for (const governs of [
      ["!test/**", "**"],
      ["**", "!test/**"],
    ]) {
      const matches = C.governed({ root: "app", governs });
      expect(matches("app/test/a.ts")).toBe(false);
      expect(matches("app/src/a.ts")).toBe(true);
    }
    write(root, "src/a.ts", "export const a=1");
    write(
      root,
      "tenet.toml",
      'version=1\n[pack]\nuse=[]\n[policy]\nprofile="strict"\n[roles]\nproduction=["src/**"]\ntest=["**/*.ts"]',
    );
    expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(ContractConfigError);
  },
);

effectTest("migration retains conflicting legacy scope declarations as an issue", function* () {
  const root = yield* fixture({});
  const path = ".contracts/old/CONTRACT.md";
  write(
    root,
    path,
    "---\nname: Old\npaths: src/**\ngoverns: test/**\n---\n## Rules\nPreserve behavior.",
  );
  const view = yield* C.openPreview(root, []);
  const result = yield* inspectLegacy(view);
  expect(result.issues.some((i) => i.path === path && i.message.includes("disagree"))).toBe(true);
  expect(view.policy.contracts).toHaveLength(0);
});

effectTest("the nominated scope and graph examples meet the named input rules", function* () {
  const paths = ["contracts/policy/scope.ts", "graph/resolution/components.ts"];
  const sources = paths.map((path) => [
    path,
    readFileSync(new URL("../../src/" + path, import.meta.url), "utf8"),
  ]);
  const graph = yield* graphOf(Object.fromEntries(sources));
  for (const path of paths) {
    const { value, gaps } = yield* graph.typescriptFacts(path);
    expect(gaps).toEqual([]);
    expect(value?.functions.length).toBeGreaterThan(0);
    const violations = value?.functions.filter((fn) => {
      const result = C.assessArguments(fn);
      return result?.inputs || result?.options;
    });
    expect(violations?.map((fn) => fn.name)).toEqual([]);
  }
});

effectTest("pressure counts applicable clause text separately from whole documents", function* () {
  const policy =
    document("app", ["src/**"]).replace(
      "owner: team",
      'owner: team\nscopes: {extra: ["src/a.ts"]}',
    ) + "\n## Extra rule {#extra}\nOnly here.";
  const root = yield* fixture({
    "tenet.toml": config("typescript@2"),
    ".contracts/app/CONTRACT.md": policy,
    "src/a.ts": "export {}",
    "src/b.ts": "export {}",
  });
  const { pressure } = yield* C.health(yield* C.openPreview(root, standards));
  expect(pressure.wordsPerFile.max).toBe(policy.split(/\s+/u).length);
  expect(pressure).toMatchObject({
    applicableClauseWordsPerFile: { files: 2, median: 5, p95: 7, max: 7 },
    heaviestFiles: [
      { path: "src/a.ts", applicableClauseWords: 7 },
      { path: "src/b.ts", applicableClauseWords: 3 },
    ],
  });
});
