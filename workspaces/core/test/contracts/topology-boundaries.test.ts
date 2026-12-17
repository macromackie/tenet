import { expect } from "bun:test";
import { Effect } from "effect";
import { openProject, placement } from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import {
  config,
  fake,
  fixture,
  inventory,
  open,
  output,
  scenario,
  target,
  write,
} from "../tools/probe.ts";

const contract =
  '---\nid: rules\nkind: package\nowner: team\ntopology: package-boundaries.json\ngoverns: ["**/*.ts","**/*.rs"]\n---\n## Imports {#edges}\nRespect package permissions.';
function row(name: string, manifest: string, manager = "npm") {
  return {
    name,
    manifest,
    manager,
    ownership: name + " implementation",
    testSources: ["test/**"],
    testSupport: false,
    tsconfig: "",
    builtins: [],
    dependencies: [],
  };
}
const support = { ...row("lib", "support/package.json"), testSupport: true };
const client = {
  ...row("app", "app/package.json"),
  dependencies: [{ manifest: support.manifest, testOnly: true }],
};
const cargo = row("lib", "crate/Cargo.toml", "cargo");
const packages = [client, support, cargo];
const files = {
  "tenet.toml": config("universal@1"),
  ".contracts/p/CONTRACT.md": contract,
  "app/package.json": '{"name":"app","devDependencies":{"lib":"1"}}',
  "support/package.json": '{"name":"lib","exports":"./index.ts"}',
  "support/index.ts": "export const test = 1",
  "crate/Cargo.toml": '[package]\nname="lib"\nversion="1.0.0"',
  "crate/src/lib.rs": "pub fn go() {}",
  "package-boundaries.json": JSON.stringify({
    packages,
    exclusions: [{ pattern: "**/dist/**", reason: "built files" }],
  }),
};
const inspect = Effect.fnUntraced(function* (root: string) {
  const input = yield* inventory(root);
  const probes = yield* open(
    input,
    fake(() => Effect.succeed(output())),
  );
  return (yield* probes.await(target(probes, "universal@1#module-dag"))).receipt;
});

scenario(
  "manifest identity keeps same-named crates distinct and test permission depends on both role and source",
  function* () {
    const root = yield* fixture({ ...files, "app/test/run.ts": 'import "lib"' });
    const valid = yield* inspect(root);
    expect(valid.result, JSON.stringify(valid)).toBe("pass");
    const project = yield* openProject({ root, base: null }, standards);
    expect(project.head.policy.topology?.nodes).toHaveLength(3);
    expect((yield* placement(project.head, "app/test/run.ts", [])).allowed).toContain("lib");
    expect((yield* placement(project.head, "app/src/main.ts", [])).allowed).not.toContain("lib");
    for (const path of ["app/src/main.ts", "app/src/other.test.ts", "app/src/types.ts"]) {
      write(
        root,
        path,
        path.endsWith("types.ts") ? 'import type {test} from "lib"' : 'import "lib"',
      );
      const receipt = yield* inspect(root);
      expect(
        receipt.diagnostics.some(
          (d) => d.location?.path === path && d.observed.includes("test-only"),
        ),
      ).toBeTrue();
    }
  },
);

scenario("invalid or ambiguous declarations fail before they can grant permission", function* () {
  const root = yield* fixture(files);
  const read = () => openProject({ root, base: null }, standards);
  for (const document of [
    { packages: [...packages, client] },
    { packages: [client, cargo] },
    { packages: [...packages, { ...client, manifest: "missing/package.json" }] },
    { packages: [{ ...cargo, manager: "npm" }] },
    { packages: [{ ...cargo, manifest: "crate/../crate/Cargo.toml" }] },
    { packages, exclusions: [{ pattern: "**", reason: "" }] },
    { packages, exclusions: [{ pattern: "../*", reason: "outside" }] },
    { packages, exclusions: [{ pattern: "app/**", reason: "overlap" }] },
    { packages, other: { lane: "shared", layer: 0 } },
    {
      packages: [
        support,
        { ...client, dependencies: [...client.dependencies, ...client.dependencies] },
      ],
    },
  ]) {
    write(root, "package-boundaries.json", JSON.stringify(document));
    expect((yield* Effect.result(read()))._tag, JSON.stringify(document)).toBe("Failure");
  }
  write(
    root,
    ".contracts/p/CONTRACT.md",
    contract.replace("topology: package-boundaries.json\n", ""),
  );
  expect((yield* read()).head.policy.topology).toBeNull();
});

scenario("legacy layers and manifest-keyed policies bind independently", function* () {
  const root = yield* fixture(files);
  for (const document of [
    { app: { layer: 2, lane: "node" }, lib: { layer: 1, lane: "shared" } },
    { packages: Object.fromEntries(packages.map((p) => [p.manifest, p])) },
  ]) {
    write(root, "package-boundaries.json", JSON.stringify(document));
    const result = yield* inspect(root);
    expect(result.result, JSON.stringify(result)).toBe("pass");
  }
});
