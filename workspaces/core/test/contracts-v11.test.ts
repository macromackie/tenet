import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { Effect, type Scope } from "effect";
import { overlay } from "../src/snapshot/index.ts";
import * as C from "../src/contracts/index.ts";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

function options(files: Record<string, string>) {
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return {
    root: resolve(import.meta.dir, "../../../.contracts/product"),
    base: null,
    cache: null,
    overlay,
  };
}

const path = ".contracts/layers/CONTRACT.md";

function policy(table: string, governs = ["src/**"]) {
  return `---
id: layers
owner: team
kind: package
governs: ${JSON.stringify(governs)}
---
## Layers {#layers}
${table}`;
}

scenario(
  "workspace manifests resolve scoped package rows across application and library roots",
  function* () {
    const project = yield* C.openProject(
      options({
        [path]: policy(
          `| Layer | Package | Allowed dependencies |
| --- | --- | --- |
| wire | \`@exo/protocol\` | none |
| state | @exo/store | @exo/protocol |
| entry | @exo/platform | @exo/store, @exo/protocol |`,
          ["apps/**", "packages/**"],
        ),
        "packages/protocol/package.json": '{"name":"@exo/protocol"}',
        "packages/store/package.json": '{"name":"@exo/store"}',
        "apps/platform/package.json": '{"name":"@exo/platform"}',
      }),
      [],
    );
    expect(project.head.policy.topology).toMatchObject({
      declared: true,
      kind: "packages",
      roots: ["packages/protocol", "packages/store", "apps/platform"],
      edges: { "@exo/platform": ["@exo/store", "@exo/protocol"] },
    });
  },
);

scenario("nested package tables retain lane, layer and consumer constraints", function* () {
  const contract = yield* C.parseContract(
    "workspaces/core/" + path,
    policy(
      `| Package | Lane | Layer | Allowed dependencies | Allowed consumers |
| --- | --- | --- | --- | --- |
| @m/protocol | shared | 0 | — | @m/server |
| @m/server | worker | 7 | @m/protocol | none |`,
      ["packages/shared/**", "packages/worker/**"],
    ),
  );
  const topology = yield* C.parseTopology([contract]);
  expect(topology.roots).toEqual([
    "workspaces/core/packages/shared",
    "workspaces/core/packages/worker",
  ]);
  expect(topology.nodes[0]).toMatchObject({
    name: "@m/protocol",
    lane: "shared",
    layer: "0",
    allowed: [],
    allowedConsumers: ["@m/server"],
  });
  expect(C.topologyRoot(topology)).toBeNull();
});

scenario(
  "directory rows override scope defaults and fenced examples never declare a graph",
  function* () {
    const rows = `| Module | Allowed direct dependencies | Root |
| --- | --- | --- |
| tools | none | lib/ |
| cli | tools | apps/cli/src |`;
    const contract = yield* C.parseContract(path, policy(rows));
    expect((yield* C.parseTopology([contract])).roots).toEqual(["lib", "apps/cli/src"]);
    const example = yield* C.parseContract(path, policy("~~~\n" + rows + "\n~~~"));
    expect((yield* C.parseTopology([example])).declared).toBe(false);
    const invalid = yield* C.parseContract(path, policy(rows.replace("lib/", "../lib")));
    expect(yield* Effect.flip(C.parseTopology([invalid]))).toBeInstanceOf(
      C.ContractValidationError,
    );
  },
);

scenario(
  "package aliases resolve internal edges without treating third-party libraries as modules",
  function* () {
    const source = policy(
      `| Package | Owns | May depend on |
| --- | --- | --- |
| @exo/protocol | wire | zod |
| apps/cli | runtime | protocol |`,
      ["**/*"],
    );
    const contract = yield* C.parseContract(path, source);
    const topology = yield* C.parseTopology([contract]);
    expect(topology.edges["apps/cli"]).toEqual(["@exo/protocol"]);
    expect(topology.roots).toContain("apps/cli");
    const cycle = yield* C.parseContract(path, source.replace("zod", "apps/cli"));
    expect((yield* Effect.flip(C.parseTopology([cycle]))).message).toMatch(/cycle/iu);
  },
);

const legacy = `---
name: code-typescript-package-boundaries
message: Check public imports.
paths:
  - "src/**/*.ts"
---
## Local adaptations
Preserve these.
`;

scenario(
  "working tree migration reports legacy topology without granting it authority",
  function* () {
    const layers = `---
name: package-layers
notes: |
  Extra legacy metadata.
---
## Rules
| Package | Owns | May depend on |
| --- | --- | --- |
| @exo/store | storage | none |
| apps/cli | runtime | store |`;
    const files = options({ [path]: layers, "libs/storage/package.json": '{"name":"@exo/store"}' });
    const preview = { ...files, base: null, headOnly: true };
    expect(yield* Effect.flip(C.openProject(preview, []))).toBeInstanceOf(C.ContractParseError);
    const { head } = yield* C.openProject({ ...preview, allowLegacy: true }, []);
    expect(head.policy.topology).toBeNull();
    const report = yield* C.inspectLegacy(head, head.runtime);
    expect(report.contracts[0]?.topology).toMatchObject({
      roots: ["libs/storage", "apps/cli"],
      edges: { "apps/cli": ["@exo/store"] },
    });
  },
);

scenario(
  "legacy inspection inventories nested scopes and lock files without adopting them",
  function* () {
    const child = "apps/cli/.contracts/group/003-boundaries";
    const nested = "workspaces/core/.contracts/134-product/CONTRACT.md";
    const files = options({
      ".tenet.lock": "root",
      "apps/cli/.tenet.lock": "nested",
      [path]: policy("Current policy"),
      [child + "/CONTRACT.md"]: legacy,
      [child + "/checks/verify.ts"]: "",
      [nested]: '---\nname: wire-format\npaths: ["packages/shared/**"]\n---\n## Rules',
      ".contracts/005-contract-maintenance/CONTRACT.md": "---\nname: contract-maintenance\n---\n",
      ".contracts/005-contract-maintenance/check.sh": "",
      "node_modules/b/.contracts/CONTRACT.md": legacy,
      "apps/.local/.tenet.lock": "",
    });
    expect(yield* Effect.flip(C.openProject(files, []))).toBeInstanceOf(C.ContractParseError);
    const { head, base } = yield* C.openProject(
      { ...files, headOnly: true, allowLegacy: true },
      [],
    );
    expect(head).toBe(base);
    expect(head.policy.contracts.map((c) => c.id)).toEqual(["layers"]);
    const report = yield* C.inspectLegacy(head, head.runtime);
    expect(report.locks).toEqual([".tenet.lock", "apps/cli/.tenet.lock"]);
    expect(report.contracts).toHaveLength(3);
    expect(report.contracts[0]).toMatchObject({
      candidate_overlaps: [],
      proposedGoverns: [],
      scopeRoot: ".",
      hasChecks: true,
    });
    expect(report.contracts[1]).toMatchObject({
      scopeRoot: "apps/cli",
      candidate_overlaps: [],
      legacyName: "code-typescript-package-boundaries",
      hasLocalAdaptations: true,
      hasChecks: true,
      proposedGoverns: ["src/**/*.ts"],
    });
    expect(report.contracts[2]).toMatchObject({
      path: nested,
      scopeRoot: "workspaces/core",
      candidate_overlaps: [],
      proposedKind: "package",
      proposedGoverns: ["packages/shared/**"],
    });
  },
);

scenario("malformed inputs remain visible without losing other migration candidates", function* () {
  const files = options({ [path]: legacy, ".contracts/broken/CONTRACT.md": "---\nname: [\n---\n" });
  const { head } = yield* C.openPreview({ root: files.root, overlay: [] }, []);
  const revision = yield* overlay(
    { base: head.snapshot, head: head.snapshot, changes: [] },
    files.overlay,
  );
  const get: C.Analysis["read"]["get"] = (query, input) => query.evaluate({ get }, input);
  const report = yield* C.inspectLegacy(revision.head, { get });
  expect(report.contracts.map((c) => c.path)).toEqual([path]);
  expect(report.issues[0]?.path).toBe(".contracts/broken/CONTRACT.md");
  expect(yield* Effect.flip(C.openProject({ ...files, allowLegacy: true }, []))).toBeInstanceOf(
    C.ContractParseError,
  );
});

scenario("stale scopes report each missed glob relative to its own workspace", function* () {
  const moved = "packages/shared/protocol/upstream/**";
  const nested = "workspaces/core/" + path;
  const contract = yield* C.parseContract(nested, policy("Scope", ["src/**", moved, "old/**"]));
  const files = [
    "workspaces/core/src/main.ts",
    "packages/shared/protocol/upstream/file",
    "workspaces/core2/old/file",
  ];
  expect(C.findStaleScopes([contract], files)).toEqual([
    { id: "layers", path: nested, glob: moved },
    { id: "layers", path: nested, glob: "old/**" },
  ]);
});
