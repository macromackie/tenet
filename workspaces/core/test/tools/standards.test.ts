import { expect } from "bun:test";
import { Effect } from "effect";
import * as C from "../../src/contracts/index.ts";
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
} from "./probe.ts";
import { commit } from "./declared.ts";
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
scenario("examples require actual prerequisite receipts despite valid shape", function* () {
  const name = "universal@1#canonical-examples";
  const declaration = contract.replace(
    "kind: package",
    "kind: function\nexample: {path: a.ts, export: run, shape: function}",
  );
  const root = yield* fixture({
    "tenet.toml": universal,
    ".contracts/api/CONTRACT.md": declaration,
    "a.ts": body(50),
  });
  const example = Effect.fnUntraced(function* () {
    const p = yield* open(yield* inventory(root), sandbox);
    const id = target(p, name);
    expect(p.menu.targets.find((t) => t.id === id)?.dependsOn).toContain(target(p, sizes));
    return (yield* p.await(id)).receipt;
  });
  const before = yield* example();
  expect(before.result, JSON.stringify(before)).toBe("pass");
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

scenario("a sibling's function violation leaves a verified example eligible", function* () {
  const root = yield* fixture({
    "tenet.toml": universal,
    ".contracts/api/CONTRACT.md": contract.replace(
      "kind: package",
      "kind: function\nexample: {path: a.ts, export: run, shape: function}",
    ),
    "a.ts": body(50),
    "b.ts": body(51),
  });
  const p = yield* open(yield* inventory(root), sandbox);
  const receipt = (yield* p.await(target(p, "universal@1#canonical-examples"))).receipt;
  expect(receipt.result, receipt.gaps.join()).toBe("pass");
  expect(receipt.covered).toEqual(["api"]);
  expect((yield* p.await(target(p, sizes))).receipt.result).toBe("fail");
});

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
