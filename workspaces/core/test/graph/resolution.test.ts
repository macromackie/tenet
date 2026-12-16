import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { capture } from "../../src/snapshot/index.ts";
import { test, expect, afterEach, beforeEach } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { Effect, type Scope } from "effect";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-foundation-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function write(path: string, text: string | Uint8Array) {
  const name = join(root, path);
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, text);
}
function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

scenario(
  "inherited aliases, re-exports and type and test edges retain their usage and callers",
  function* () {
    write(
      "base.json",
      JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@lib/*": ["lib/*"] } } }),
    );
    write("tsconfig.json", '{"extends":"./base.json"}');
    write("lib/api.ts", "export interface Port {run():void}");
    write("index.ts", "export type {Port as Gateway} from '@lib/api'");
    write(
      "src.ts",
      "import type {Gateway} from './index'; export class Client implements Gateway {run(){console.log(1)}}",
    );
    write("test/a.ts", "import {Client} from '../src'; new Client().run()");
    const graph = yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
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
scenario("Rust modules and Python relative imports resolve to their owning sources", function* () {
  write("Cargo.toml", '[package]\nname="app"\nversion="0.1.0"');
  write("src/lib.rs", "pub mod api;");
  write("src/api.rs", "pub fn read() {}");
  write("pkg/pyproject.toml", '[project]\nname="pkg"\nversion="0.1.0"');
  write("pkg/mod.py", "from .api import run\nrun()");
  write("pkg/api.py", "def run():\n    pass\n");
  const graph = yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
  expect((yield* graph.owner("src/api.rs")).value?.manifest).toBe("Cargo.toml");
  expect((yield* graph.owner("pkg/api.py")).value?.manifest).toBe("pkg/pyproject.toml");
  expect((yield* graph.imports("src/lib.rs")).value[0]?.to).toBe("src/api.rs");
  expect((yield* graph.imports("pkg/mod.py")).value[0]?.to).toBe("pkg/api.py");
});
scenario(
  "components retain self-loops and dependencies precede their runtime consumers",
  function* () {
    write("a.ts", "import './b'");
    write("b.ts", "import './b'");
    write("c.ts", "import './d'");
    write("d.ts", "import './c'");
    const graph = yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
    expect((yield* graph.runtimeComponents(".")).value).toEqual([["b.ts"], ["c.ts", "d.ts"]]);
    const order = (yield* graph.orderedComponents(".")).value.flat();
    expect(order.indexOf("b.ts")).toBeLessThan(order.indexOf("a.ts"));
    expect((yield* graph.components(".")).value).toContainEqual(["a.ts"]);
  },
);
