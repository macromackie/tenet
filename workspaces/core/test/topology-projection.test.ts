import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { Effect, type Scope } from "effect";
import * as C from "../src/contracts/index.ts";
import { packageOwner } from "../src/graph/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const config = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const document = "ws/.contracts/design/CONTRACT.md";
const header = '---\nid: design\nowner: team\nkind: boundary\ngoverns: ["**/*"]\n';
const title = "---\n## Design {#layers}\n";
const policy = header + "topology: dependencies.json\n" + title;
const src = "ws/dependencies.json";
const low = {
  layer: 1,
  lane: "shared",
  owns: "API",
  dialect: "plain",
  kind: "library",
  criterion: "reuse",
};
const app = { layer: 2, lane: "worker" };
const manifest = "ws/app/package.json";
const files = {
  [document]: policy,
  [src]: JSON.stringify({ api: low, app }),
  "ws/api/package.json": '{"name":"api","exports":{".":"./index.ts"}}',
  "ws/api/index.ts": "export const value=1",
  "ws/api/private.ts": "export const secret=1",
  [manifest]: '{"name":"app","dependencies":{"api":"workspace:*"}}',
  "ws/app/index.ts": "import 'api'",
};

function open(files: Record<string, string>) {
  const overlay = Object.entries({ "tenet.toml": config, ...files }).map(([path, text]) => ({
    path,
    text,
  }));
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  return C.openProject({ root, overlay, base: null, headOnly: true, cache: null }, standards);
}
const inspect = Effect.fnUntraced(function* (files: Record<string, string>) {
  const project = yield* open(files);
  const { head } = project;
  const get: C.Analysis["read"]["get"] = (q, path) =>
    Effect.map(head.runtime.run(q, path), (t) => t.value);
  const inventory = yield* C.compile(project, "all", "mechanical");
  const item = inventory.items.find(
    (i) => i.cell === "head/head" && i.clause.endsWith("module-dag"),
  );
  if (!item) throw Error("Missing module-dag");
  const result = yield* analyzers.inspect({ ...head, read: { get } }, item);
  return { get, graph: head.graph, policy: head.policy, result };
});

scenario(
  "structured manifests obey strict layer, lane and consumer constraints independently",
  function* () {
    const clean = yield* inspect(files);
    expect(clean.result).toMatchObject({ failures: [], gap: null });
    expect(clean.policy.topology?.edges.app).toEqual(["api"]);
    for (const [constraint, message] of [
      [{ layer: 2 }, "Equal layer"],
      [{ layer: 3 }, "Upward layer"],
      [{ lane: "node" }, "Cross-lane"],
      [{ consumers: [] }, "Disallowed consumer"],
      [{ consumers: ["other"] }, "Disallowed consumer"],
    ] as const) {
      const json = JSON.stringify({ api: { ...low, ...constraint }, app });
      const changed = yield* inspect({ ...files, [src]: json });
      expect(changed.policy.digest).not.toBe(clean.policy.digest);
      expect(
        changed.result.failures.some((d) => d.path === manifest && d.message.includes(message)),
      ).toBe(true);
    }
  },
);

scenario(
  "development, optional and peer dependencies respect third-party confinement",
  function* () {
    const topology = JSON.stringify({ api: { ...low, confines: ["cookie"] }, app });
    for (const kind of [
      "dependencies",
      "peerDependencies",
      "optionalDependencies",
      "devDependencies",
    ]) {
      const pkg = { name: "app", [kind]: { cookie: "1" } };
      const { result } = yield* inspect({
        ...files,
        [src]: topology,
        [manifest]: JSON.stringify(pkg),
        "ws/app/index.ts": "import 'cookie/parser'",
      });
      expect(result.failures.map((d) => d.path)).toEqual([manifest, "ws/app/index.ts"]);
      expect(result.failures.every((d) => d.message.includes("Confined dependency"))).toBe(true);
    }
  },
);

scenario(
  "missing declarations, missing rows and a private entry bypass remain distinguishable",
  function* () {
    const { result } = yield* inspect({
      ...files,
      [manifest]: '{"name":"app"}',
      "ws/app/index.ts": "import '../api/private'",
      "ws/extra/package.json": '{"name":"extra"}',
    });
    const messages = result.failures.map((d) => d.message).join();
    expect(messages).toContain("Private import");
    expect(messages).toContain("Missing runtime dependency");
    expect(result.gap).toContain("No topology row for package extra");
  },
);

scenario(
  "invalid sources and contradictory declarations fail during policy discovery",
  function* () {
    for (const text of [
      "{",
      '{"api":{"layer":1,"lane":"unknown"}}',
      '{"api":{"layer":0,"lane":"node","layer":1}}',
      JSON.stringify({ api: { ...low, confines: ["app"] }, app }),
    ]) {
      expect(yield* Effect.flip(open({ ...files, [src]: text }))).toBeInstanceOf(
        C.ContractProjectionError,
      );
    }
    const duplicate = policy.replace("id: design", "id: other");
    expect(
      (yield* Effect.flip(open({ ...files, "ws/.contracts/other/CONTRACT.md": duplicate })))
        .message,
    ).toContain("Duplicate topology");
    const table = "| Package | May depend on |\n| --- | --- |\n| app | api |";
    expect((yield* Effect.flip(open({ ...files, [document]: policy + table }))).message).toContain(
      "Conflicting",
    );
  },
);

scenario("Cargo and Node roots stay distinct in either manifest order", function* () {
  const table = "| Package | May depend on |\n| --- | --- |\n| exo | none |\n| . | none |";
  const { result, get, graph } = yield* inspect({
    ".contracts/design/CONTRACT.md": header + title + table,
    "package.json": '{"name":"exo"}',
    "Cargo.toml": "[workspace]\nmembers=[]",
    "index.ts": "export {}",
    "build.rs": "fn main(){}",
  });
  expect(result).toMatchObject({ gap: null, failures: [] });
  const packages = (yield* get(graph.packages, ".")).value;
  for (const ordered of [packages, [...packages].reverse()]) {
    expect(packageOwner(ordered, "index.ts")).toMatchObject({ id: "exo", ecosystem: "node" });
    expect(packageOwner(ordered, "build.rs")).toMatchObject({
      id: ".",
      ecosystem: "cargo",
      virtual: true,
    });
  }
});

scenario(
  "test imports retain encapsulation checks and impact edges without closing a runtime cycle",
  function* () {
    const path = "ws/api/bridge.ts";
    const input = {
      ...files,
      "ws/api/index.ts": "import './bridge'; export const value=1",
      "ws/api/package.json": '{"name":"api","devDependencies":{"app":"*"}}',
      [manifest]: '{"name":"app","dependencies":{"api":"*"},"exports":"./index.ts"}',
      [path]: "import '../app/index.ts'",
    };
    const dev = yield* inspect({
      ...input,
      "tenet.toml": config + '\n[roles]\ntest=["ws/api/bridge.ts"]',
    });
    expect((yield* dev.get(dev.graph.imports, path)).value[0]?.usage).toBe("test");
    expect((yield* dev.get(dev.graph.reverse, "ws/app/index.ts")).value).toContain(path);
    expect((yield* dev.get(dev.graph.runtimeComponents, ".")).value).toEqual([]);
    expect(dev.result.failures.some((d) => d.message.includes("Private import"))).toBe(true);
    expect(dev.result.failures.some((d) => d.message.includes("cycle"))).toBe(false);
    const prod = yield* inspect(input);
    expect((yield* prod.get(prod.graph.runtimeComponents, ".")).value).toHaveLength(1);
    expect(prod.result.failures.some((d) => d.message.includes("cycle"))).toBe(true);
  },
);

scenario(
  "Markdown resolves a unique qualified label and diagnoses unsupported permissions",
  function* () {
    const table =
      "| Package | May depend on |\n| --- | --- |\n| @w/platform | none |\n| app | platform (Worker entry) |";
    const body = header + title + table;
    const { policy, result } = yield* inspect({
      [document]: body,
      "ws/platform/package.json": '{"name":"@w/platform"}',
      [manifest]: '{"name":"app"}',
    });
    expect(policy.topology?.edges.app).toEqual(["@w/platform"]);
    expect(result.support).toMatchObject({ qualifiers: ["platform (Worker entry)"] });
    const expression = "and testing in development";
    const error = yield* Effect.flip(
      open({ [document]: body.replace("platform (Worker entry)", expression) }),
    );
    expect(error.message).toContain(expression);
  },
);

scenario("an alias cannot redirect a public package name to a private file", function* () {
  const { result } = yield* inspect({
    ...files,
    "ws/tsconfig.json": '{"compilerOptions":{"paths":{"api":["api/private.ts"]}}}',
  });
  expect(result.failures.map((f) => f.message)).toEqual([
    "Private import api bypasses api exports",
  ]);
});

scenario("a structured declaration without manifests cannot earn topology coverage", function* () {
  const { result } = yield* inspect({ [document]: policy, [src]: JSON.stringify({ app }) });
  expect(result.gap).toContain("No package manifests for structured topology under ws");
});

scenario("a bundled license notice cannot hide executable private imports", function* () {
  const path = "ws/licenses/notice.js";
  const inputs = {
    ...files,
    "ws/package.json": '{"name":"root"}',
    [src]: JSON.stringify({ api: low, app, root: { layer: 7, lane: "node", consumers: [] } }),
    "ws/app/index.ts": "import '../licenses/notice.js'",
    [path]: "/*! License */",
  };
  expect((yield* inspect(inputs)).result).toMatchObject({ failures: [], gap: null });
  const named = { ...inputs, "ws/app/index.ts": "import {secret} from '../licenses/notice.js'" };
  expect(
    (yield* inspect(named)).result.failures.some((f) => f.message.includes("Private import")),
  ).toBeTrue();
  const code = { ...inputs, [path]: "/*! License */ doWork(); /*! other */" };
  expect(
    (yield* inspect(code)).result.failures.some((f) => f.message.includes("Private import")),
  ).toBeTrue();
});

scenario("private test imports explain the reverse dependency once per site", function* () {
  const table = [
    "| Package | May depend on |",
    "| --- | --- |",
    "| apps/platform | none |",
    "| apps/web | apps/platform |",
  ].join("\n");
  const path = "apps/platform/test/sign-in.test.ts";
  const { result } = yield* inspect({
    ".contracts/design/CONTRACT.md": header + title + table,
    "apps/platform/package.json": '{"name":"@exo/platform"}',
    "apps/web/package.json": '{"name":"@exo/web","dependencies":{"@exo/platform":"*"}}',
    "apps/web/src/session.ts": "export const session = 1",
    "apps/web/src/server.ts": "export const server = 1",
    [path]: "import '../../web/src/session.ts'\nimport '../../web/src/server.ts'",
  });
  expect(result.gap).toBeNull();
  expect(result.failures.map((d) => [d.path, d.line])).toEqual([
    [path, 1],
    [path, 2],
  ]);
  for (const defect of result.failures) {
    expect(defect.message).toContain("Private import");
    expect(defect.message).toContain("Missing test dependency @exo/web");
    expect(defect.message).toContain("Undeclared dependency apps/platform → apps/web");
    expect(defect.guidance).toContain("apps/web → apps/platform");
    expect(defect.guidance).toMatch(/move .*test.*apps\/web/iu);
  }
});
