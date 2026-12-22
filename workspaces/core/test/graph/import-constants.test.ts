import { expect } from "bun:test";
import { effectTest } from "../fixture.ts";
import { graphOf } from "./fixture.ts";

const source = `import {join as build} from "node:path";
import * as path from "node:path";
import {pathToFileURL} from "node:url";
const cli = build(import.meta.dirname, "../cli", "dist/exo.mjs");
const url = pathToFileURL(cli);
const {run}=await import(url.href); run("ls");
await import(pathToFileURL(path.join(import.meta.dirname,"local.mjs")));`;

effectTest(
  "constant file URL imports name the absent output and resolve captured files",
  function* () {
    const path = "apps/web/test.ts";
    const target = "apps/cli/dist/exo.mjs";
    const files = { [path]: source, "apps/web/local.mjs": "export {}" };
    const missing = yield* (yield* graphOf(files)).imports(path);
    expect(missing.gaps).toHaveLength(1);
    expect(missing.gaps[0]).toContain("dist/exo.mjs");
    expect(missing.gaps[0]).toContain("output");
    const graph = yield* graphOf({
      ...files,
      [target]: 'export {spawn as run} from "node:child_process"',
    });
    const captured = yield* graph.imports(path);
    expect(
      (yield* graph.operations(path)).value?.operations.some((o) => o.kind === "child-process"),
    ).toBeTrue();
    expect(captured.gaps).toEqual([]);
    expect(captured.value.filter((e) => e.kind === "dynamic").map((e) => e.to)).toEqual([
      target,
      "apps/web/local.mjs",
    ]);
  },
);

effectTest(
  "shadowed helpers, mutable inputs and runtime segments cannot prove a target",
  function* () {
    const graph = yield* graphOf({
      "app.ts":
        source.slice(0, source.indexOf("const url")) +
        `
 function f(build){return import(pathToFileURL(build(import.meta.dirname,"x")).href)}
 function g(cli){return import(pathToFileURL(cli).href)}
 const changed=pathToFileURL(cli); changed.pathname="elsewhere"; import(changed.href);
 let other=cli; import(pathToFileURL(other));
 import(pathToFileURL(build(import.meta.dirname,process.argv[2])).href);
 `,
    });
    const result = yield* graph.imports("app.ts");
    expect(result.value.filter((e) => e.kind === "dynamic")).toEqual([]);
    expect(result.issues.map((i) => i.kind)).toEqual(Array(5).fill("dynamic_import"));
    expect(result.issues.at(-1)?.origin).toBe("argv_bundle");
  },
);
