import { graphAt } from "./fixture.ts";
import { gitScenario, scenario } from "../fixture.ts";
import { AttributedImpact } from "../../src/contracts/planning/plan-schema.ts";
import { impact } from "../../src/contracts/planning/change-impact.ts";
import * as C from "../../src/contracts/index.ts";
import { Effect, Schema, Tracer } from "effect";
import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { capture, captureGenerated, fingerprint } from "../../src/snapshot/index.ts";
import { expect } from "bun:test";

scenario("impact resolves the same edges without full extraction", function* ({ root, write }) {
  yield* write("api.ts", 'import "./dep"; export const value = 1');
  yield* write("caller.ts", 'import "./api"');
  yield* write("dep.ts", 'import "./missing"');
  const graph = yield* graphAt(root);
  const spans = new Set<string>();
  const tracer = Tracer.make({
    span(options) {
      spans.add(options.name);
      return Tracer.nativeTracer.span(options);
    },
  });
  const result = yield* graph.closure(["api.ts"], "impact").pipe(Effect.withTracer(tracer));
  expect(spans).toContain("tenet.graph.imports");
  for (const query of ["linked", "syntax", "metrics", "measure"])
    expect(spans).not.toContain("tenet.graph." + query);
  expect(result.value.callers).toEqual(["caller.ts"]);
  expect(result.value.imports).toEqual(["api.ts", "dep.ts"]);
  expect(result.value.candidates).toContain("missing.ts");
  expect(result.value.widened).toBe("repo");

  const full = yield* graphAt(root);
  const edges = [];
  for (const path of ["api.ts", "caller.ts", "dep.ts"]) {
    const linked = yield* full.linked(path);
    const callers = path === "api.ts" ? ["caller.ts"] : [];
    edges.push([path, fingerprint(["relations/2", linked.value?.imports ?? [], callers])]);
    if (path === "dep.ts") expect(result.issues).toEqual(linked.issues);
  }
  expect(result.value.edges).toBe(fingerprint(["edges/2", edges]));
  expect(result).toEqual(yield* full.closure(["api.ts"], "impact"));
});

scenario(
  "closure fingerprints preserve ordered individual symbol queries",
  function* ({ root, write }) {
    yield* write("api.ts", "export interface Api { start(): void } export default class Base {}");
    yield* write(
      "bar.ts",
      'import {Api as A} from "./api"; export {A as B}; export {default as Root} from "./api"',
    );
    yield* write(
      "impl.ts",
      'import * as lib from "./bar"; export class Impl extends lib.Root implements lib.B {start(){}}',
    );
    yield* write("ns.ts", 'export * as api from "./api"');
    const graph = yield* graphAt(root);
    const paths = ["api.ts", "bar.ts", "impl.ts", "ns.ts"];
    const symbols = [];
    const edges = [];
    const gaps = new Set<string>();
    for (const path of paths) {
      const file = (yield* graph.linked(path)).value;
      const sets = [];
      for (const symbol of file?.symbols ?? []) {
        if (symbol.shape === "method") continue;
        const refs = yield* graph.references(symbol.id);
        const matches = yield* graph.implementations(symbol.id);
        sets.push([symbol.id, refs.value, matches.value]);
        for (const gap of refs.gaps) gaps.add(gap);
      }
      symbols.push([path, fingerprint(["symbolSets/2", sets])]);
      edges.push([
        path,
        fingerprint(["relations/2", file?.imports ?? [], (yield* graph.reverse(path)).value]),
      ]);
    }
    const result = yield* graph.closure(["api.ts"]);
    expect(result.value.symbolSets).toBe(fingerprint(["symbols/2", symbols]));
    expect(result.value.edges).toBe(fingerprint(["edges/2", edges]));
    expect(result.value.callers).toEqual(paths.slice(1));
    expect(result.value.implementations).toEqual(["impl.ts"]);
    expect(result.gaps).toContain("ns.ts: unsupported namespace re-export");
    expect(result.gaps).toEqual([...gaps].sort());
  },
);

scenario(
  "a shared library does not connect a test edit to another app's dynamic import",
  function* ({ root, write }) {
    yield* write("lib.ts", "export const x=1");
    yield* write("platform/test.ts", "import {x} from '../lib'; export const y=x");
    yield* write("web/load.ts", "import {x} from '../lib'; export const z=import(x)");
    const graph = yield* graphAt(root);
    const { value, gaps } = yield* graph.closure(["platform/test.ts"]);
    expect(value.imports).toContain("lib.ts");
    expect(value.callers).not.toContain("web/load.ts");
    expect(value.widened).toBe("none");
    expect(gaps).toEqual([]);
  },
);

scenario(
  "an empty implementation set expires on the first implementation and reaches indirect callers",
  function* ({ root, write }) {
    yield* write("api.ts", "export interface Api {}");
    yield* write("tsconfig.json", "{}");
    const cache = yield* makeParseCache();
    const before = yield* graphAt(root, cache);
    const empty = (yield* before.closure(["api.ts"])).value;
    expect(empty.implementations).toEqual([]);
    yield* write("impl.ts", "import type {Api} from './api';export class Impl implements Api {}");
    yield* write("caller.js", "import {Impl} from './impl'; export const start=()=>new Impl()");
    yield* write("entry.ts", "import {start} from './caller'; start()");
    const after = yield* graphAt(root, cache);
    const boundary = (yield* after.closure(["api.ts"])).value;
    expect(boundary.symbolSets).not.toBe(empty.symbolSets);
    expect(boundary.implementations).toContain("impl.ts");
    expect(boundary.callers).toContain("entry.ts");
    expect(boundary.configs).toContain("tsconfig.json");
  },
);
scenario(
  "unresolved dynamic reach widens while preserving the resolver gap and generated absence",
  function* ({ root, write }) {
    yield* write("app.ts", "import './output'; import(name)");
    yield* write("other.ts", "export const value=0");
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
  function* ({ root, write }) {
    yield* write(".gitignore", "out/\n");
    yield* write("package.json", '{"name":"app"}');
    yield* write("main.ts", "import {value} from './out/model'; export const x=value");
    yield* write("out/model.ts", "export const value=17");
    const revision = yield* captureGenerated(yield* capture(root, null), [
      "out/model.ts",
      "out/absent.ts",
    ]);
    const graph = yield* createGraph(revision.head, yield* makeParseCache());
    yield* write("out/model.ts", "export const value=18");
    expect((yield* graph.imports("main.ts")).value[0]?.to).toBe("out/model.ts");
    expect((yield* graph.source("out/model.ts")).value).toContain("17");
    expect((yield* graph.owner("out/model.ts")).value).toBeNull();
    expect((yield* graph.owner("out/absent.ts")).value).toBeNull();
    expect((yield* graph.metrics("out/model.ts")).value).toBeNull();
    expect((yield* graph.closure(["main.ts"])).value.configs).toContain("out/model.ts");
  },
);

gitScenario(
  "workspace versions reach readers, dependency changes reach importers and test edits keep upstream evidence separate",
  function* ({ root, write, commit }) {
    for (const area of ["cli", "lib", "test", "other"]) {
      yield* write(
        ".contracts/" + area + "/CONTRACT.md",
        `---\nid: ${area}\nkind: machine\nowner: team\ngoverns: ["${area}/**"]\n---\n## Answer {#answer}\nReturn the result.`,
      );
    }
    const pkg = (version: string) =>
      JSON.stringify({ name: "app", version, dependencies: { driver: "^1" } });
    const lock = (version: string, driver: string) =>
      JSON.stringify({
        workspaces: { "": { version } },
        packages: { driver: ["driver@" + driver, "", {}] },
      });
    yield* write("package.json", pkg("1"));
    yield* write("bun.lock", lock("1", "1"));
    yield* write("cli/main.ts", 'import {version} from "../package.json"; console.log(version)');
    yield* write("lib/db.ts", 'import "driver"; export const n=1');
    yield* write("test/a.ts", 'import "../lib/db";export const ok=true');
    yield* write("other/no.py", "pass");
    yield* commit();
    yield* write("package.json", pkg("2"));
    yield* write("bun.lock", lock("2", "1"));
    yield* write("test/a.ts", 'import "../lib/db";export const ok=false');
    const project = yield* C.openProject({ root, base: null }, []);
    const { attribution } = yield* impact(project, "changed");
    expect(Schema.is(AttributedImpact)(attribution)).toBeTrue();
    expect(attribution.configuration.map((c) => c.kind)).toEqual(Array(4).fill("version"));
    expect(attribution.dependencies).toContain("lib/db.ts");
    const reviews = Effect.fnUntraced(function* () {
      const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
      return plan.claims
        .filter((c) => c.disposition === "review")
        .map((c) => c.row)
        .sort();
    });
    expect(yield* reviews()).toEqual(["cli", "test"]);
    yield* commit();
    yield* write("bun.lock", lock("2", "2"));
    expect(yield* reviews()).toEqual(["lib", "test"]);
    yield* commit();
    yield* write("new.ts", 'import "./lib/db"');
    expect(yield* reviews()).toContain("lib");
  },
);

gitScenario(
  "inherited compiler settings reach the configured project and missing candidates expire",
  function* ({ root, write, commit }) {
    yield* write("shared.json", '{"compilerOptions":{"strict":false}}');
    yield* write("client/tsconfig.json", '{"extends":"../shared.json"}');
    yield* write("client/main.ts", 'import {n} from "./lib";export {n}');
    yield* write("client/lib/index.ts", "export const n=1");
    yield* write("server/main.ts", "export const n=2");
    yield* write("server/tsconfig.json", "{}");
    yield* commit();
    yield* write("shared.json", '{"compilerOptions":{"strict":true}}');
    const project = yield* C.openProject({ root, base: null }, []);
    const change = yield* impact(project, "changed");
    expect(change.paths.has("client/main.ts")).toBeTrue();
    expect(change.paths.has("server/main.ts")).toBeFalse();
    expect(change.attribution.configuration.map((c) => c.kind)).toEqual(["compiler", "compiler"]);
    expect(change.attribution.dependencies).toContain("client/lib.ts");
    yield* commit();
    yield* write("client/lib.ts", "export const n=3");
    const replacement = yield* C.openProject({ root, base: null }, []);
    expect((yield* impact(replacement, "changed")).paths.has("client/main.ts")).toBeTrue();
    expect((yield* replacement.base.graph.imports("client/main.ts")).value[0]?.to).toBe(
      "client/lib/index.ts",
    );
    expect((yield* replacement.head.graph.imports("client/main.ts")).value[0]?.to).toBe(
      "client/lib.ts",
    );
  },
);

gitScenario(
  "invalid manifest inputs retain package uncertainty and unrelated languages stay separate",
  function* ({ root, write, commit }) {
    yield* write("pkg/package.json", '{"name":"app","version":"1"}');
    yield* write("pkg/main.ts", "export const n=1");
    yield* write("pkg/service.py", "pass");
    yield* write("other/app.ts", "export {}");
    yield* commit();
    yield* write("pkg/package.json", "{");
    const change = yield* impact(yield* C.openProject({ root, base: null }, []), "changed");
    const unresolved = change.attribution.configuration.find((c) => c.path === "pkg/package.json");
    expect(unresolved?.widened).toEqual({ scope: "package", root: "pkg" });
    expect(unresolved?.kind).toBe("unresolved");
    expect(change.paths.has("pkg/main.ts")).toBeTrue();
    expect(change.paths.has("pkg/service.py")).toBeFalse();
    expect(change.paths.has("other/app.ts")).toBeFalse();
  },
);

gitScenario(
  "version edits distinguish manifest fields and keep uncertain reads",
  function* ({ root, write, commit }) {
    yield* write("package.json", '{"name":"app","version":"1"}');
    yield* write("name.ts", 'import pkg from "./package.json"; export const id=pkg.name');
    yield* write("direct.ts", 'import {name} from "./package.json"; export const id=name');
    yield* write("version.ts", 'import pkg from "./package.json"; export const tag=pkg.version');
    yield* write("dynamic.ts", 'import pkg from "./package.json"; export const tag=pkg[key]');
    yield* write("whole.ts", 'import pkg from "./package.json";export const all=pkg');
    yield* commit();
    yield* write("package.json", '{"name":"app","version":"2"}');
    const change = yield* impact(yield* C.openProject({ root, base: null }, []), "changed");
    expect(change.attribution.affected).toEqual([
      "dynamic.ts",
      "package.json",
      "version.ts",
      "whole.ts",
    ]);
    expect(change.attribution.configuration[0]?.consumers).toEqual([
      "dynamic.ts",
      "version.ts",
      "whole.ts",
    ]);
  },
);
