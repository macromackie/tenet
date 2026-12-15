import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { Effect, type Scope } from "effect";
import * as C from "../src/contracts/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const config = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const manifest = '[package]\nname="demo"';
const policy =
  '---\nid: design\nowner: team\nkind: boundary\ngoverns: ["**/*"]\n---\n## Design {#layers}\n| Package | May depend on |\n| --- | --- |\n| demo | none |';
const project = Effect.fnUntraced(function* (files: Record<string, string>) {
  const overlay = Object.entries({
    "tenet.toml": config,
    "Cargo.toml": manifest,
    ".contracts/design/CONTRACT.md": policy,
    ...files,
  }).map(([path, text]) => ({ path, text }));
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const project = yield* C.openProject(
    { root, overlay, base: null, headOnly: true, cache: null },
    standards,
  );
  const { head } = project;
  const get: C.Analysis["read"]["get"] = (q, path) =>
    Effect.map(head.runtime.run(q, path), (t) => t.value);
  const inventory = yield* C.compile(project, "all", "mechanical");
  const items = inventory.items.filter((i) => i.cell === "head/head");
  const check = (item: C.Obligation) => analyzers.inspect({ ...head, read: { get } }, item);
  return { get, graph: head.graph, items, check };
});

scenario(
  "crate, grouped aliases and repeated super resolve through external and nested inline modules",
  function* () {
    const root = "code/root.rs";
    const child = "code/outer/mod.rs";
    const leaf = "code/outer/leaf.rs";
    const { get, graph } = yield* project({
      "Cargo.toml": manifest + '\n[lib]\npath="code/root.rs"\n[[bin]]\npath="bin/custom.rs"',
      [root]: "mod outer; pub struct Api; fn start(){}",
      [child]: "use crate::Api as Public; mod leaf; mod inner { pub struct Local; }",
      [leaf]:
        "use super::{Public as Renamed,inner::Local}; mod nested { use super::super::super::start; }",
      "bin/custom.rs": "mod cli; fn boot(){}",
      "bin/cli.rs": "use super::boot;",
    });
    const imports = yield* get(graph.imports, leaf);
    expect(imports.gaps).toEqual([]);
    expect(imports.value.map((e) => e.to)).toEqual([root, child, root]);
    expect((yield* get(graph.imports, "bin/cli.rs")).value[0]?.to).toBe("bin/custom.rs");
  },
);

scenario(
  "one uncaptured include accounts for every generated reference without concealing a real missing declaration",
  function* () {
    const file = "src/lib.rs";
    const { items, check, graph, get } = yield* project({
      [file]:
        'mod one; mod two; mod plain; include!(concat!(env!("OUT_DIR"), "/generated.rs")); fn apply(){}',
      "src/one.rs": "use super::{apply, MIGRATIONS};",
      "src/two.rs": "use super::MIGRATIONS as items;",
      "src/plain.rs":
        'mod child {use super::missing;} fn log(){println!("{}",format!("test"));vec![1];include_str!("log");}',
    });
    const one = yield* get(graph.imports, "src/one.rs");
    const two = yield* get(graph.imports, "src/two.rs");
    expect(one.issues).toMatchObject([
      { path: file, kind: "macro_expansion", origin: "cargo_out_dir" },
    ]);
    expect(one.gaps.join()).toContain("$OUT_DIR/generated.rs");
    expect(two.issues).toEqual(one.issues);
    expect(one.value[0]?.to).toBe(file);
    const item = items.find((i) => i.clause.endsWith("module-dag"));
    if (!item) throw Error("Missing topology check");
    const result = yield* check(item);
    expect(result.failures.map((f) => f.message)).toEqual([
      "Unresolved internal import super::missing",
    ]);
    expect(result.gap?.split("\n")).toHaveLength(1);
    expect(result.support).toMatchObject({ issues: one.issues });
  },
);

scenario(
  "production obligations survive adjacent test functions and cfg descendants",
  function* () {
    const body = "{\n" + "// work\n".repeat(52) + "}";
    const path = "src/lib.rs";
    const { items, check, get, graph } = yield* project({
      [path]:
        "fn ship()" +
        body +
        "\n#[test]\nfn test_ship()" +
        body +
        "\n#[cfg(test)] mod checks { fn helper()" +
        body +
        " mod child; }",
      "src/checks/child.rs": "fn verify()" + body,
      "src/standalone.rs": "#[test] fn only()" + body,
    });
    const facts = yield* get(graph.facts, path);
    expect(facts.value?.role?.role).toBe("production");
    expect(facts.value?.symbols.map((s) => [s.name, s.role])).toEqual([
      ["ship", "production"],
      ["test_ship", "test"],
      ["checks", "test"],
      ["helper", "test"],
      ["child", "test"],
    ]);
    for (const testPath of ["src/checks/child.rs", "src/standalone.rs"])
      expect((yield* get(graph.role, testPath)).value.role).toBe("test");
    const functions = items.filter((i) => i.clause.endsWith("function-ceiling"));
    expect(functions.map((i) => i.subject)).toEqual([path + "#ship"]);
    for (const item of functions) expect((yield* check(item)).failures).toHaveLength(1);
  },
);

scenario(
  "an inline self import stays inside the module, while a missing external module is unresolved",
  function* () {
    const path = "src/main.rs";
    const { get, graph } = yield* project({
      [path]: "mod inner { mod defs { pub struct T; } use self::defs::T; } mod absent;",
    });
    const imports = yield* get(graph.imports, path);
    expect(imports.value[0]?.to).toBe(path);
    expect(imports.issues).toMatchObject([
      { kind: "resolution", detail: expect.stringContaining("absent") },
    ]);
    expect((yield* get(graph.runtimeComponents, ".")).value).toEqual([]);
  },
);

scenario("an inline include only makes declarations in its own module uncertain", function* () {
  const path = "src/lib.rs";
  const { get, graph } = yield* project({
    [path]:
      'mod generated { include!(concat!(env!("OUT_DIR"), "/generated.rs")); mod child { use super::ITEM; } } mod other { use super::absent; }',
  });
  const imports = yield* get(graph.imports, path);
  expect(imports.value.map((edge) => edge.issue?.kind)).toEqual(["macro_expansion", "resolution"]);
  expect(imports.issues).toHaveLength(2);
  expect((yield* get(graph.metrics, path)).gaps).toEqual([]);
});
