import { graphAt } from "./fixture.ts";
import { capture, captureGenerated } from "../../src/snapshot/index.ts";
import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { scenario } from "../fixture.ts";

scenario(
  "inherited aliases, re-exports and type and test edges retain their usage and callers",
  function* ({ root, write }) {
    yield* write(
      "base.json",
      JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@lib/*": ["lib/*"] } } }),
    );
    yield* write("tsconfig.json", '{"extends":"./base.json"}');
    yield* write("lib/api.ts", "export interface Port {run():void}");
    yield* write("index.ts", "export type {Port as Gateway} from '@lib/api'");
    yield* write(
      "src.ts",
      "import type {Gateway} from './index'; export class Client implements Gateway {run(){console.log(1)}}",
    );
    yield* write("test/a.ts", "import {Client} from '../src'; new Client().run()");
    const graph = yield* graphAt(root);
    expect((yield* graph.imports("index.ts")).value[0]).toMatchObject({
      to: "lib/api.ts",
      usage: "type",
    });
    expect((yield* graph.imports("test/a.ts")).value[0]?.usage).toBe("test");
    expect((yield* graph.reverse("src.ts")).value).toEqual(["test/a.ts"]);
    const id = (yield* graph.facts("lib/api.ts")).value?.symbols[0]?.id;
    if (!id) return yield* Effect.die("missing port");
    expect((yield* graph.references(id)).value.map((s) => s.path)).toContain("src.ts");
    expect((yield* graph.implementations(id)).value.map((s) => s.name)).toEqual(["Client"]);
    expect((yield* graph.operations("src.ts")).value?.operations.length).toBeGreaterThan(0);
  },
);
scenario(
  "Rust modules and Python relative imports resolve to their owning sources",
  function* ({ root, write }) {
    yield* write("Cargo.toml", '[package]\nname="app"\nversion="0.1.0"');
    yield* write("src/lib.rs", "pub mod api;");
    yield* write("src/api.rs", "pub fn read() {}");
    yield* write("pkg/pyproject.toml", '[project]\nname="pkg"\nversion="0.1.0"');
    yield* write("pkg/mod.py", "from .api import run\nrun()");
    yield* write("pkg/api.py", "def run():\n    pass\n");
    const graph = yield* graphAt(root);
    expect((yield* graph.owner("src/api.rs")).value?.manifest).toBe("Cargo.toml");
    expect((yield* graph.owner("pkg/api.py")).value?.manifest).toBe("pkg/pyproject.toml");
    expect((yield* graph.imports("src/lib.rs")).value[0]?.to).toBe("src/api.rs");
    expect((yield* graph.imports("pkg/mod.py")).value[0]?.to).toBe("pkg/api.py");
  },
);
scenario(
  "components retain self-loops and dependencies precede their runtime consumers",
  function* ({ root, write }) {
    yield* write("a.ts", "import './b'");
    yield* write("b.ts", "import './b'");
    yield* write("c.ts", "import './d'");
    yield* write("d.ts", "import './c'");
    const graph = yield* graphAt(root);
    expect((yield* graph.runtimeComponents(".")).value).toEqual([["b.ts"], ["c.ts", "d.ts"]]);
    const order = (yield* graph.orderedComponents(".")).value.flat();
    expect(order.indexOf("b.ts")).toBeLessThan(order.indexOf("a.ts"));
    expect((yield* graph.components(".")).value).toContainEqual(["a.ts"]);
  },
);

scenario(
  "external JSON stays external while local data requires frozen, valid bytes",
  function* ({ root, write }) {
    yield* write("parser.ts", 'import {version} from "oxc-parser/package.json"; export {version}');
    yield* write(
      "derived.ts",
      'import {version} from "dep/package.json"; export const text=version.trim()',
    );
    yield* write("forward.ts", 'export {version} from "dep/package.json"');
    yield* write("alias.ts", 'import {version} from "./forward"; export const text=version.trim()');
    yield* write("bad.json", "{");
    yield* write("local.ts", 'import "./missing.json"; import "./bad.json"');
    const graph = yield* graphAt(root);
    expect((yield* graph.imports("parser.ts")).value[0]).toMatchObject({
      external: true,
      to: null,
    });
    expect((yield* graph.closure(["parser.ts"])).gaps).toEqual([]);
    for (const path of ["derived.ts", "alias.ts"]) {
      expect((yield* graph.imports(path)).gaps).toEqual([]);
      expect((yield* graph.operations(path)).gaps.join()).toContain("Unsupported external JSON");
    }
    const local = yield* graph.imports("local.ts");
    expect(local.gaps.join()).toContain("missing.json");
    expect(local.gaps.join()).toContain("invalid JSON");
  },
);

scenario(
  "import-only adjacency matches full diagnostics, provenance and missing candidates",
  function* ({ root, write }) {
    yield* write("api.ts", "export interface T {}");
    yield* write("broken.ts", 'import { from "./api";');
    yield* write("global.ts", "const local = 1");
    yield* write(
      "test/load.ts",
      [
        'import "../api"; export type {T} from "../api"; export * from "../api";',
        'type T = import("../api").T; import api = require("../api");',
        'require("../api"); import("../api"); import "../absent";',
        "const bundle = process.argv[2]; import(bundle); import(pathToFileURL(name)); require(name);",
        'import ""; class C { [key]() {} } interface I { [key](): void }',
      ].join("\n"),
    );
    const { head } = yield* captureGenerated(yield* capture(root, null), ["absent.ts"]);
    const narrow = yield* createGraph(head, yield* makeParseCache());
    const full = yield* createGraph(head, yield* makeParseCache());
    const paths = ["api.ts", "broken.ts", "global.ts", "test/load.ts"];
    for (const path of paths) yield* full.facts(path);
    expect((yield* narrow.reverse("absent.ts")).value).toEqual(["test/load.ts"]);
    for (const path of paths) {
      expect(yield* narrow.imports(path)).toEqual(yield* full.imports(path));
      expect(yield* narrow.reverse(path)).toEqual(yield* full.reverse(path));
    }
    expect((yield* narrow.imports("broken.ts")).issues[0]?.kind).toBe("parse");
    expect((yield* narrow.imports("global.ts")).gaps.join()).toContain("Global script");
    const { value, issues } = yield* narrow.imports("test/load.ts");
    expect(value.map((edge) => edge.kind)).toEqual([
      "static",
      "reexport",
      "reexport",
      "static",
      "require",
      "require",
      "dynamic",
      "static",
    ]);
    expect(value.every((edge) => edge.usage === "test")).toBeTrue();
    expect(issues.slice(0, 2).map((i) => i.detail)).toEqual([
      "unsupported computed method",
      "unsupported computed method",
    ]);
    expect(issues.map((i) => i.origin).filter(Boolean)).toEqual([
      "argv_bundle",
      "file_url",
      "declared_generated",
    ]);
    expect(value.at(-1)?.issue).toMatchObject({ kind: "generated_input", input: "absent.ts" });
    expect(issues.map((i) => i.detail)).toContain("invalid import specifier");
  },
);
