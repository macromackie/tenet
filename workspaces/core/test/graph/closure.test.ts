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
  "a shared library does not connect a test edit to another app's dynamic import",
  function* () {
    write("lib.ts", "export const x=1");
    write("platform/test.ts", "import {x} from '../lib'; export const y=x");
    write("web/load.ts", "import {x} from '../lib'; export const z=import(x)");
    const graph = yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
    const { value, gaps } = yield* graph.closure(["platform/test.ts"]);
    expect(value.imports).toContain("lib.ts");
    expect(value.callers).not.toContain("web/load.ts");
    expect(value.widened).toBe("none");
    expect(gaps).toEqual([]);
  },
);

import { captureGenerated } from "../../src/snapshot/index.ts";
scenario(
  "an empty implementation set expires on the first implementation and reaches indirect callers",
  function* () {
    write("api.ts", "export interface Api {}");
    write("tsconfig.json", "{}");
    const cache = yield* makeParseCache();
    const before = yield* createGraph((yield* capture(root, null)).head, cache);
    const empty = (yield* before.closure(["api.ts"])).value;
    expect(empty.implementations).toEqual([]);
    write("impl.ts", "import type {Api} from './api';export class Impl implements Api {}");
    write("caller.js", "import {Impl} from './impl'; export const start=()=>new Impl()");
    write("entry.ts", "import {start} from './caller'; start()");
    const after = yield* createGraph((yield* capture(root, null)).head, cache);
    const boundary = (yield* after.closure(["api.ts"])).value;
    expect(boundary.symbolSets).not.toBe(empty.symbolSets);
    expect(boundary.implementations).toContain("impl.ts");
    expect(boundary.callers).toContain("entry.ts");
    expect(boundary.configs).toContain("tsconfig.json");
  },
);
scenario(
  "unresolved dynamic reach widens while preserving the resolver gap and generated absence",
  function* () {
    write("app.ts", "import './output'; import(name)");
    write("other.ts", "export const value=0");
    const revision = yield* captureGenerated(yield* capture(root, null), ["output.ts"]);
    const graph = yield* createGraph(revision.head, yield* makeParseCache());
    const { value, gaps } = yield* graph.closure(["app.ts"]);
    expect(value.candidates).toContain("output.ts");
    expect(value.configs).toContain("output.ts");
    expect(value.widened).toBe("repo");
    expect(gaps.length).toBeGreaterThan(0);
  },
);
scenario(
  "auxiliary modules resolve from frozen bytes without entering package or size inventory",
  function* () {
    write(".gitignore", "out/\n");
    write("package.json", '{"name":"app"}');
    write("main.ts", "import {value} from './out/model'; export const x=value");
    write("out/model.ts", "export const value=17");
    const revision = yield* captureGenerated(yield* capture(root, null), [
      "out/model.ts",
      "out/absent.ts",
    ]);
    const graph = yield* createGraph(revision.head, yield* makeParseCache());
    write("out/model.ts", "export const value=18");
    expect((yield* graph.imports("main.ts")).value[0]?.to).toBe("out/model.ts");
    expect((yield* graph.source("out/model.ts")).value).toContain("17");
    expect((yield* graph.owner("out/model.ts")).value).toBeNull();
    expect((yield* graph.owner("out/absent.ts")).value).toBeNull();
    expect((yield* graph.metrics("out/model.ts")).value).toBeNull();
    expect((yield* graph.closure(["main.ts"])).value.configs).toContain("out/model.ts");
  },
);
