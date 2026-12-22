import { fixture, effectTest, write } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect, Layer, Tracer } from "effect";
import { selectSubjects } from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/catalog.ts";
import { prepare } from "../../src/tools/manifest.ts";
import { nativeInvocation } from "../../src/tools/native.ts";
import { defaults, SandboxLive, SandboxService } from "../../src/sandbox/index.ts";
import { fake, output, inventory, config, memory, open, target } from "./probe.ts";

const script = '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 1;exit 0;fi\n';
const files = {
  "tenet.toml": config("typescript@1") + '[roles]\ngenerated=["generated.ts"]',
  ".gitignore": "node_modules/\ngenerated.ts\n",
  "a.ts": 'import "./generated"',
  "tsconfig.json": "{}",
  "node_modules/.bin/tsc":
    script +
    'test -f generated.ts && grep -q good generated.ts || { echo "a.ts(1,1): error TS1000: missing"; exit 2; }',
  "node_modules/.bin/oxfmt":
    script + 'test ! -f generated.ts && ! echo "$@" | grep -q generated.ts',
  "node_modules/.bin/oxlint":
    script + 'test ! -f generated.ts && echo \'{"diagnostics":[],"number_of_files":1}\'',
};

effectTest(
  "generated absence, appearance and edits change only compiler inputs, with no staging or preflight on a warm hit",
  function* () {
    const root = yield* fixture(files);
    const { store } = memory();
    const steps: string[] = [];
    const tracer = Tracer.make({
      span(o) {
        steps.push(o.name);
        return Tracer.nativeTracer.span(o);
      },
    });
    const check = Effect.fnUntraced(function* () {
      const probes = yield* open(yield* inventory(root), SandboxLive, store);
      if (!probes.validate || !probes.fence) throw Error("Missing batch validation");
      steps.push("inventory-complete");
      yield* probes.validate();
      const ids = ["tsc", "oxlint", "oxfmt"].map((tool) => target(probes, tool));
      const results = yield* Effect.forEach(ids, (id) => probes.await(id), {
        concurrency: "unbounded",
      });
      steps.push("fence");
      yield* probes.fence(ids);
      return { ids, results, states: results.map((s) => s.receipt.result) };
    }, Effect.withTracer(tracer));
    const absent = yield* check();
    expect(absent.states, JSON.stringify(absent.results.map((s) => s.receipt.gaps))).toEqual([
      "fail",
      "pass",
      "pass",
    ]);
    expect(steps.filter((name) => name === "tenet.sandbox.fingerprint")).toHaveLength(1);
    expect(steps.filter((name) => name === "tenet.sandbox.installation")).toHaveLength(1);
    steps.length = 0;
    const warm = yield* check();
    expect(warm.results.every((r) => r.hit)).toBe(true);
    const physical = "tenet.sandbox.physicalValidation";
    expect(
      steps.filter((s) => s === physical || s === "inventory-complete" || s === "fence"),
    ).toEqual([physical, "inventory-complete", "fence", physical]);
    for (const step of ["materialize", "installation", "probe", "execute"])
      expect(steps).not.toContain("tenet.sandbox." + step);
    write(root, "generated.ts", "good");
    const present = yield* check();
    expect(present.states).toEqual(["pass", "pass", "pass"]);
    expect(present.ids.slice(1)).toEqual(absent.ids.slice(1));
    expect(present.ids[0]).not.toBe(absent.ids[0]);
    write(root, "generated.ts", "bad");
    const changed = yield* check();
    expect(changed.states[0]).toBe("fail");
    expect(changed.ids[0]).not.toBe(present.ids[0]);
  },
);

effectTest(
  "only packages supplied by the verified installation allow a narrow compiler view",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("typescript@1"),
      ".gitignore": "node_modules/\n",
      "app/tsconfig.json": "{}",
      "app/a.ts": 'import "@vendor/widget";',
      "elsewhere/other.ts": "export {}",
      "node_modules/.bin/tsc":
        script +
        'if test -e ../elsewhere/other.ts; then echo "a.ts(1,1): error TS1000: broad"; exit 2; fi',
    });
    const run = Effect.fnUntraced(function* () {
      const probes = yield* open(yield* inventory(root), SandboxLive);
      const compiler = probes.menu.targets.find(
        (t) => t.tool === "tsc" && t.targets.includes("app"),
      );
      if (!compiler) throw new Error("Missing compiler");
      return (yield* probes.await(compiler.id)).receipt;
    });
    expect((yield* run()).diagnostics[0]?.code).toBe("TS1000");
    write(
      root,
      "node_modules/@vendor/widget/package.json",
      '{"name":"@vendor/widget","types":"index.d.ts"}',
    );
    write(root, "node_modules/@vendor/widget/index.d.ts", "export {}");
    expect((yield* run()).result).toBe("pass");
    write(root, "elsewhere/package.json", '{"name":"@vendor/widget","exports":"./missing.ts"}');
    expect((yield* run()).diagnostics[0]?.code).toBe("TS1000");
  },
);

const compilerFiles = Effect.fnUntraced(function* (root: string) {
  const { project } = yield* inventory(root);
  const rule = standards.flatMap((s) => s.rules).find((r) => r.tool === "tsc");
  if (!rule) throw Error("Missing compiler rule");
  const { members } = yield* selectSubjects(project, "head/head", rule);
  const app = members.find((m) => m.target === "app");
  if (!app) throw Error("Missing app compiler");
  const invocation = yield* nativeInvocation(project.head, "tsc", app);
  const sandbox = yield* Effect.provide(SandboxService, yield* Layer.build(SandboxLive));
  const prepared = yield* prepare(sandbox, root, "tsc", invocation, defaults);
  return prepared.inv.files;
});

const appFiles = {
  "tenet.toml": config("typescript@1"),
  ".gitignore": "node_modules/\n",
  "app/tsconfig.json": "{}",
  "other/b.ts": "export {}",
  "node_modules/.bin/tsc": script,
};

effectTest("subpaths require their package in the frozen installation", function* () {
  const root = yield* fixture({ ...appFiles, "app/a.ts": 'import "@noble/hashes/blake3.js";' });
  expect(yield* compilerFiles(root)).toContain("other/b.ts");
  write(
    root,
    "node_modules/@noble/hashes/package.json",
    '{"name":"@noble/hashes","exports":{"./blake3.js":"./blake3.js"}}',
  );
  write(root, "node_modules/@noble/hashes/blake3.js", "export {}");
  expect(yield* compilerFiles(root)).not.toContain("other/b.ts");
  write(root, "app/a.ts", 'import "@noble/hashes/../other";');
  expect(yield* compilerFiles(root)).toContain("other/b.ts");
  write(root, "app/a.ts", 'import "@noble/hashes/blake3.js";');
  write(root, "other/package.json", '{"name":"@noble/hashes","exports":{}}');
  expect(yield* compilerFiles(root)).toContain("other/b.ts");
});

effectTest("Bun built-ins and Markdown imports retain their compiler dependencies", function* () {
  const root = yield* fixture({
    ...appFiles,
    "app/a.ts": 'import "bun:test"; import "bun:sqlite"; import "../other/guide.md";',
    "other/guide.md": "# Guide",
    "other/guide.d.md.ts": "export default 1;",
  });
  const files = yield* compilerFiles(root);
  expect(files).not.toContain("other/b.ts");
  expect(files).toContain("other/guide.d.md.ts");
});

effectTest("only compiler references widen a project with a references function", function* () {
  const source = 'export function references() { return `\n/// <reference types="fake" />\n` }';
  const root = yield* fixture({
    ...appFiles,
    "app/tsconfig.json": '{ /* references */ "exclude": ["references"], }',
    "app/a.ts": source,
  });
  expect(yield* compilerFiles(root)).not.toContain("other/b.ts");
  write(root, "app/a.ts", '/* header */\n/// <reference path="../other/b.ts" />\n' + source);
  expect(yield* compilerFiles(root)).toContain("other/b.ts");
  write(root, "app/a.ts", source);
  write(root, "app/tsconfig.json", '{ "references": [{ "path": "../other" }], }');
  expect(yield* compilerFiles(root)).toContain("other/b.ts");
});

effectTest(
  "inherited declarations and their imports mount without unrelated workspace sources",
  function* () {
    const input = yield* inventory(
      yield* fixture({
        "tenet.toml": config("typescript@1"),
        "lint/base.json": '{"files":["types/strict-globals.d.ts"]}',
        "lint/types/strict-globals.d.ts": 'declare const globalValue: import("./shared").Value;',
        "lint/types/shared.d.ts": "export type Value = number",
        "app/tsconfig.json": '{"extends":"../lint/base.json","include":["src"]}',
        "app/src/a.ts": "export const value = globalValue",
        "unknown/tsconfig.json": '{"extends":"../lint/base.json"}',
        "unknown/a.ts": 'import "./missing"',
        "unrelated/file.ts": "export {}",
      }),
    );
    const mounted = new Map<string, string[]>();
    const probes = yield* open(
      input,
      fake(({ cwd, files }) => {
        mounted.set(
          cwd,
          files.map((f) => f.path),
        );
        return Effect.succeed(output());
      }),
    );
    for (const t of probes.menu.targets) if (t.tool === "tsc") yield* probes.await(t.id);
    expect(mounted.get("app")).toEqual([
      "app/src/a.ts",
      "app/tsconfig.json",
      "lint/base.json",
      "lint/types/shared.d.ts",
      "lint/types/strict-globals.d.ts",
      "unknown/tsconfig.json",
    ]);
    expect(mounted.get("unknown")).toContain("unrelated/file.ts");
  },
);
