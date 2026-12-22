import { receiptFor, config, fake, inventory, open, output } from "./probe.ts";
import { fixture, effectTest } from "../fixture.ts";
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { runtimeFolderComponents } from "../../src/tools/index.ts";
import { parseConfig } from "../../src/contracts/index.ts";
import { payload } from "../../src/graph/automation/embedded-programs.ts";

const inspect = Effect.fnUntraced(function* (
  files: Record<string, string>,
  rule: string,
  count = 0,
) {
  const sandbox = fake(() =>
    Effect.succeed(output(JSON.stringify({ diagnostics: [], number_of_files: count }))),
  );
  const probes = yield* open(yield* inventory(yield* fixture(files)), sandbox);
  return yield* receiptFor(probes, rule);
});
const universal = config("universal@2");
const junk = "universal@2#zero-junk";
function manifest(name: string, ...deps: string[]) {
  return JSON.stringify({ name, dependencies: Object.fromEntries(deps.map((dep) => [dep, "1"])) });
}

effectTest(
  "declared package builds consume imports and browser entry points, not idle exports",
  function* () {
    const files = {
      "tenet.toml": universal,
      "web/package.json": JSON.stringify({
        name: "web",
        scripts: { build: "bun --no-env-file build.ts" },
      }),
      "web/build.ts":
        'import {join} from "node:path"; import {render} from "./src/site"; render();Bun.build({entrypoints:[join(import.meta.dir,"src/client.ts")]});',
      "scripts/unused.ts": 'import {stale} from "../web/src/site";stale();',
      "web/src/site.ts": "export function render(){}; export function stale(){}",
      "web/src/client.ts": "export {}; document.title='Hello';",
    };
    const report = yield* inspect(files, junk);
    expect(report.gaps).toEqual([]);
    expect(report.diagnostics.map((d) => d.observed)).toEqual([
      "Unconsumed export stale in web/src/site.ts.",
    ]);
    const inactive = yield* inspect({ ...files, "web/package.json": manifest("web") }, junk);
    expect(inactive.gaps.join()).toContain("No production entry for web/package.json");
  },
);

effectTest("manifest demand belongs to the executable package even in a test tree", function* () {
  const receipt = yield* inspect(
    {
      "tenet.toml": universal,
      "packages/testing/package.json": manifest("@suite/testing", "db", "only-test"),
      "packages/testing/src/worker.ts": 'import "db/client"',
      "packages/testing/test/check.ts": 'import "only-test"',
      "packages/smoke/package.json": manifest("@suite/smoke", "agent"),
      "packages/smoke/src/run.ts": 'import "agent"',
      "app/package.json": manifest(
        "app",
        "db",
        "only-test",
        "@suite/hash",
        "types",
        "compiler",
        "unused",
      ),
      "app/src/main.ts":
        'import "./fixtures/api"; import type {A} from "types";import {type B} from "compiler";',
      "app/src/fixtures/api.ts": 'import "@suite/hash/sum"',
      "app/test/test.ts": 'import "only-test"',
    },
    junk,
  );
  expect(receipt.gaps).toEqual([]);
  expect(receipt.diagnostics.map((d) => d.anchor).sort()).toEqual([
    '["app/package.json","db"]',
    '["app/package.json","only-test"]',
    '["app/package.json","unused"]',
    '["packages/testing/package.json","only-test"]',
  ]);
});

effectTest("only compatible required peers of consumed installations justify demand", function* () {
  const files = {
    "tenet.toml": universal,
    "package.json": manifest("app", "client", "@db/driver", "extra", "stale", "other"),
    "src/main.ts": 'import "client/api"',
  };
  const lock = (version: string) =>
    JSON.stringify({
      packages: {
        client: [
          "client@1.2.0",
          "",
          { peerDependencies: { "@db/driver": "^1.1.0", extra: "1" }, optionalPeers: ["extra"] },
        ],
        stale: ["stale@1.0.0", "", { peerDependencies: { other: "1" } }],
        "@db/driver": ["@db/driver@" + version, "", {}],
      },
    });
  const ok = yield* inspect({ ...files, "bun.lock": lock("1.3.0") }, junk);
  expect(ok.gaps).toEqual([]);
  expect(ok.diagnostics.map((d) => d.observed).sort()).toEqual(
    ["extra", "other", "stale"].map((n) => "Unused runtime dependency " + n + "."),
  );
  const unknown = yield* inspect({ ...files, "bun.lock": lock("2.0.0") }, junk);
  expect(unknown.gaps.join()).toContain("@db/driver");
  expect(unknown.diagnostics).toEqual(ok.diagnostics);
  const invalid = yield* inspect({ ...files, "bun.lock": "{malformed" }, junk);
  expect(invalid.result).toBe("gap");
  expect(invalid.diagnostics).toEqual([]);
});

const site = { path: "task.sh", line: 1, column: 1 };
const body = "node scripts/decoy.js\nif true; then echo ok; fi";
test("quoted filters span lines without inventing commands or hiding the next one", () => {
  const result = payload("jq -r '\n  .id | tostring\n' input.json\nbun test src", site, ".");
  expect(result.commands.map((c) => [c.at.line, c.argv[0]])).toEqual([
    [1, "jq"],
    [4, "bun"],
  ]);
});
test("heredoc redirects consume data without creating commands or programs", () => {
  for (const line of [
    "cat > bun.lock <<EOF",
    "cat <<EOF > bun.lock",
    "tee fixture.py <<EOF",
    "node script.js <<EOF",
    "python -m task <<EOF",
    "node 3<<EOF",
    "node <<EOF </dev/null",
    "cat <<EOF >data | node -",
    "cat <<EOF | node - <file",
  ]) {
    const block = payload(line + "\n" + body + "\nEOF\necho end", site, ".");
    expect(block.gaps).toEqual([]);
    expect(block.commands.map((c) => c.at.line)).not.toContain(2);
    expect(block.commands.at(-1)?.argv).toEqual(["echo", "end"]);
    expect(block.programs).toEqual([]);
  }
});
test("interpreter stdin follows wrappers, descriptors, pipelines and ordered bodies", () => {
  for (const [line, language] of [
    ["node - <<EOF", "node"],
    ["python - <<'EOF'", "python"],
    ['cat <<"EOF" | env X=1 node -', "node"],
    ["env python3 - <<-EOF", "python3"],
    ["node 3<<EOF <&3", "node"],
    ["mise exec -- node --input-type=module <<'EOF'", "node"],
    ['python3 -I -S - "$base" 2>/dev/null <<EOF', "python3"],
    ["result=$(node - <<EOF", "node"],
  ] as const) {
    const block = payload(
      line + "\n" + body + "\n" + (line.includes("<<-") ? "\t" : "") + "EOF",
      site,
      ".",
    );
    expect(block.programs.map((p) => [p.language, p.substantial])).toEqual([[language, true]]);
  }
  const multiple = payload(
    "node <<FIRST <<SECOND\necho data\nFIRST\n" + body + "\nSECOND",
    site,
    ".",
  );
  expect(multiple.programs.map((p) => p.at.line)).toEqual([4]);
  expect(payload("cat <<STOP\n" + body, site, ".").gaps).toHaveLength(1);
  expect(payload('echo "node <<EOF"\necho ok', site, ".").gaps).toEqual([]);
});

const typescript = config("typescript@2");
effectTest(
  "filename roles require adoption and retain kebab stems, routes and collision checks",
  function* () {
    const files = {
      "package.json": manifest("app", "next"),
      "src/order-line.schemas.ts": "",
      "src/order.constants.errors.ts": "",
      "src/item.types.ts": "",
      "src/OrderLine.schemas.ts": "",
      "src/item.junk.ts": "",
      "src/BadDir/item.errors.ts": "",
      "src/Bad.gen.ts": "",
      "src/app/[id]/page.tsx": "",
    };
    const rule = "typescript@2#filename-grammar";
    const strict = yield* inspect({ ...files, "tenet.toml": typescript }, rule);
    expect(strict.diagnostics).toHaveLength(6);
    const adoption = typescript + 'filenameRoles=["schemas","errors","types","constants"]';
    const adopted = yield* inspect({ ...files, "tenet.toml": adoption }, rule);
    expect(adopted.diagnostics.map((d) => d.location?.path).sort()).toEqual([
      "src/BadDir/item.errors.ts",
      "src/OrderLine.schemas.ts",
      "src/item.junk.ts",
    ]);
    expect(
      adopted.diagnostics.find((d) => d.location?.path === "src/OrderLine.schemas.ts")?.guidance,
    ).not.toContain("Rename to");
    for (const role of ["*", "utils", "shared", "schemas.*"])
      yield* Effect.flip(parseConfig(typescript + 'filenameRoles=["' + role + '"]'));
  },
);

effectTest("Oxlint distinguishes intentional skips from unexplained omissions", function* () {
  const files = {
    "tenet.toml": typescript,
    ".oxlintrc.json": '{"ignorePatterns":["licenses/*.js","**/*.stories.tsx"]}',
    "licenses/a.js": "",
    "src/ui.stories.tsx": "",
    "src/main.ts": "",
    "src/app.ts": "",
  };
  expect((yield* inspect(files, "oxlint", 2)).result).toBe("pass");
  const missing = yield* inspect(files, "oxlint", 1);
  expect(missing.result).toBe("gap");
  expect(missing.gaps.join()).toContain("1 unexplained");
});

effectTest(
  "a shortest cycle preserves all runtime contributors across its full component",
  function* () {
    const { project } = yield* inventory(
      yield* fixture({
        "tenet.toml": universal,
        "src/a/api.ts": 'import "../b/api"; import "../b/other"',
        "src/b/api.ts": 'import "../c/api"; import "../d/api"',
        "src/b/other.ts": "",
        "src/c/api.ts": 'import "../a/api"; import "../b/api"; import type {D} from "../d/api"',
        "src/d/api.ts": 'export type D=number; import type {C} from "../c/api"',
      }),
    );
    const { components, gaps } = yield* runtimeFolderComponents(project.head);
    expect(gaps).toEqual([]);
    expect(components).toHaveLength(1);
    expect(components[0]?.members).toEqual(["src/a", "src/b", "src/c"]);
    expect(components[0]?.witness).toEqual(["src/b", "src/c", "src/b"]);
    expect(components[0]?.edges.map((e) => e.target).sort()).toEqual([
      "src/a/api.ts",
      "src/b/api.ts",
      "src/b/api.ts",
      "src/b/other.ts",
      "src/c/api.ts",
    ]);
  },
);

effectTest("package-relative value use still requires runtime declarations", function* () {
  const rule = "universal@1#module-dag";
  const files = {
    "tenet.toml": universal,
    ".contracts/packages/CONTRACT.md":
      '---\nid: boundaries\nkind: package\nowner: team\ngoverns: ["**/*.ts"]\n---\n## Dependencies {#deps}\n| Package | Dependencies |\n|---|---|\n| testing | client |\n| client | none |',
    "packages/client/package.json": '{"name":"client","exports":"./index.ts"}',
    "packages/client/index.ts": "export type Data=string",
    "packages/testing/package.json": '{"name":"testing","devDependencies":{"client":"1"}}',
    "packages/testing/test/run.ts": 'import "client"',
  };
  const source = "packages/testing/src/run.ts";
  const types = yield* inspect({ ...files, [source]: 'import type {Data} from "client";' }, rule);
  expect(types.result).toBe("pass");
  const runtime = yield* inspect({ ...files, [source]: 'import "client";' }, rule);
  expect(runtime.diagnostics.map((d) => d.location?.path)).toEqual([source]);
  expect(runtime.diagnostics[0]?.observed).toContain("Missing runtime dependency client");
});

effectTest(
  "npm installation metadata binds peers to the consumer and preserves unknown versions",
  function* () {
    const files = {
      "tenet.toml": universal,
      "package.json": manifest("app", "client", "driver", "extra"),
      "src/main.ts": 'import "client"',
    };
    const packages = {
      "": {},
      "node_modules/client": {
        version: "1.1.0",
        peerDependencies: { driver: "^1", extra: "*" },
        peerDependenciesMeta: { extra: { optional: true } },
      },
    };
    const check = (data: object) =>
      inspect(
        { ...files, "package-lock.json": JSON.stringify({ packages: { ...packages, ...data } }) },
        junk,
      );
    const ok = yield* check({ "node_modules/driver": { version: "1.3.0" } });
    expect(ok.gaps).toEqual([]);
    expect(ok.diagnostics.map((d) => d.observed)).toEqual(["Unused runtime dependency extra."]);
    const missing = yield* check({});
    expect(missing.gaps.join()).toContain("driver");
    expect(missing.diagnostics).toEqual(ok.diagnostics);
  },
);
