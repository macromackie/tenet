import { expect } from "bun:test";
import { Effect } from "effect";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openProject, plan } from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { check as runCheck } from "../check/driver.ts";
import { commit } from "./declared.ts";
import { config, fake, fixture, inventory, open, output, scenario, write } from "./probe.ts";

const pack = config("universal@2");
const sandbox = fake(() => Effect.succeed(output()));
type Scope = "all" | "changed";
const check = Effect.fnUntraced(function* (root: string, rule: string, scope: Scope = "all") {
  const project = yield* openProject({ root, base: null }, standards);
  const checklist = yield* plan(project, scope);
  const probes = yield* open({ project, plan: checklist }, sandbox);
  const name = "universal@2#" + rule;
  const claim = checklist.claims.find((c) => c.clause === name && c.cell === "head/head");
  const id = probes.menu.consumers.find((c) => c.claim === claim?.id)?.target;
  if (!id) return yield* Effect.die("Missing head/head probe for " + name);
  return (yield* probes.await(id)).receipt;
});

const contractPath = ".contracts/app/CONTRACT.md";
function contract(text = "", meta = "") {
  const header = '---\nid: app\nkind: package\nowner: team\ngoverns: ["src/**"]';
  return `${header}\n${meta}\n---\n# App\n${text}\n## Check {#check}\nStay small.`;
}

scenario(
  "folder SCCs include reciprocal siblings without a file cycle and expose real witnesses",
  function* () {
    const root = yield* fixture({
      "tenet.toml": pack,
      "src/a/api.ts": 'import "../c/client"',
      "src/a/model.ts": "export type A=string",
      "src/b/api.ts": 'import "../a/model"',
      "src/b/model.ts": "export type B=string",
      "src/c/client.ts": 'import "../b/model"',
    });
    const rule = "folder-dag";
    const before = yield* check(root, rule);
    expect(before.diagnostics).toHaveLength(1);
    expect(before.diagnostics[0]?.observed).toContain("src/a → src/c → src/b → src/a");
    commit(root);
    write(root, "src/b/api.ts", 'import "../a/model";import "../c/client"');
    expect((yield* check(root, rule, "changed")).result).toBe("fail");
    commit(root);
    write(root, "src/b/api.ts", 'import "../a/model"');
    const smaller = yield* check(root, rule, "changed");
    expect(smaller.inheritedDiagnostics).toHaveLength(1);
    expect(smaller.result).toBe("pass");
    write(root, "src/b/api.ts", 'import type {A} from "../a/model";export type X=A');
    expect((yield* check(root, rule)).result).toBe("pass");
  },
);

scenario("type, dynamic, runtime and forwarding edges use a real public entry", function* () {
  const bad =
    'import type {A} from "../a/model";import "../a/model";export {x} from "../a/model";void import("../a/model");';
  const root = yield* fixture({
    "tenet.toml": pack,
    "src/a/index.ts": 'export {type A,x} from "./model"',
    "src/a/model.ts": "export type A=number;export const x=1",
    "src/b/api.ts": bad,
  });
  expect((yield* check(root, "public-entries")).diagnostics).toHaveLength(4);
  write(root, "src/b/api.ts", bad.replaceAll("a/model", "a/index"));
  expect((yield* check(root, "public-entries")).result).toBe("pass");
  write(root, contractPath, contract("", "entries: {capabilities: [src/b]}"));
  expect((yield* check(root, "public-entries")).diagnostics[0]?.observed).toContain("src/b");
  write(root, "src/b/index.ts", 'export {x} from "./api"');
  expect((yield* check(root, "public-entries")).result).toBe("pass");
});

scenario(
  "zero junk traces actual demand through aliases, stars and defaults, including deletion",
  function* () {
    const manifest = JSON.stringify({
      name: "app",
      private: true,
      bin: "./src/start.ts",
      dependencies: { "@driver/db": "1", builder: "1", ghost: "1" },
    });
    const main =
      'import {launch} from "./barrel"; import {type Note} from "./types";import "@driver/db/core";launch();';
    const root = yield* fixture({
      "tenet.toml": pack,
      "package.json": manifest,
      "src/start.ts": main,
      "src/barrel.ts": 'export * from "./alias"',
      "src/alias.ts": 'export {default as launch, stale} from "./task"',
      "src/task.ts": "export default function run(){};export const stale=1",
      "src/types.ts": "export type Note=string;export type Seen=number;export const tested=1",
      "src/old.ts": "export const old=1",
      "test/app.ts":
        'import "ghost";import "../src/old";import {tested} from "../src/types";const n:import("../src/types").Seen=tested;',
      "build.ts": 'import "builder";',
    });
    const first = yield* check(root, "zero-junk");
    expect(first.gaps).toEqual([]);
    expect(first.diagnostics.map((d) => d.location?.path).sort()).toEqual([
      "package.json",
      "src/alias.ts",
      "src/old.ts",
      "src/task.ts",
      "src/types.ts",
    ]);
    write(
      root,
      "src/start.ts",
      main +
        'import {stale} from "./barrel"; import {old} from "./old";import "ghost"; const n:Note=String(old+stale);',
    );
    const clean = yield* check(root, "zero-junk");
    expect(clean.diagnostics).toEqual([]);
    expect(clean.result).toBe("pass");
    commit(root);
    write(
      root,
      "src/start.ts",
      main + 'import {stale} from "./barrel";import "ghost"; const n:Note=String(stale);',
    );
    const broken = yield* check(root, "zero-junk", "changed");
    expect(broken.diagnostics.map((d) => d.location?.path)).toEqual(["src/old.ts"]);
  },
);

scenario("unknown roots or dynamic loading cannot justify deleting production code", function* () {
  const root = yield* fixture({ "tenet.toml": pack, "src/lib.ts": "export const value=1" });
  const rule = "zero-junk";
  expect((yield* check(root, rule)).result).toBe("gap");
  write(root, "src/main.ts", "export function load(path:string){return import(path)}");
  expect((yield* check(root, rule)).result).toBe("gap");
  write(root, "src/main.ts", 'export {}; void import("./lib")');
  expect((yield* check(root, rule)).result).toBe("pass");
  write(root, "src/main.ts", 'export * from "./lib"');
  write(root, "package.json", '{"name":"app","exports":"./src/main.ts"}');
  write(root, "src/lib.ts", "export default 1; export const value=1");
  const unused = (yield* check(root, rule)).diagnostics;
  expect(unused.map((d) => d.observed)).toEqual(["Unconsumed export default in src/lib.ts."]);
  write(root, "src/lib.ts", "export const value=1");
  write(root, "src/lib.py", "def f(): pass");
  expect((yield* check(root, rule)).result).toBe("gap");
});

scenario("Exo raw SQL, subprocesses and eval are discovered without declarations", function* () {
  const root = yield* fixture({
    "tenet.toml": pack,
    "src/db.ts":
      'import {spawn} from "node:child_process";sql.unsafe(text);spawn("ls");eval(code);fetch(url);',
  });
  const bad = yield* check(root, "hazard-discovery");
  expect(bad.diagnostics.map((d) => d.observed.split(" ")[1]).sort()).toEqual([
    "child-process",
    "eval",
    "raw-sql",
  ]);
  write(root, "src/db.ts", "export function send(url:string){return fetch(url)}");
  expect((yield* check(root, "hazard-discovery")).result).toBe("pass");
  write(
    root,
    "tenet.toml",
    pack +
      '\n[[hazard]]\nid="sql"\npath="unsafe/db.ts"\nentry="src/db.ts"\nrule="raw-sql"\nowner="app"\nreason="migration"\nremoval="replace"',
  );
  write(root, "unsafe/db.ts", "// ⚠ HAZARD\nexport function raw(text:string){sql.unsafe(text)}");
  expect((yield* check(root, "hazard-discovery")).result).toBe("pass");
  commit(root);
  write(root, "src/copy.ts", "export function raw(text:string){sql.unsafe(text)}");
  expect(
    (yield* check(root, "hazard-discovery", "changed")).diagnostics.map((d) => d.location?.path),
  ).toEqual(["src/copy.ts"]);
});

scenario(
  "Mechane Contract 019 passes over a dynamic base only when HEAD proves enforcement",
  function* () {
    const rule = "verifiable-enforcement";
    const registry = "checks/registry.ts";
    const empty = "export const registry={rules:[]} as const;";
    const claim =
      "## Rules\n- ast-grep `object-arguments` (TD-01): enforced\nReview decides exceptions.";
    const root = yield* fixture({
      "tenet.toml": pack,
      ".contracts/019/CONTRACT.md": contract(claim, `entries: {external: [${registry}]}`),
      "src/main.ts": "export {}",
      [registry]: empty,
    });
    const row = Effect.fnUntraced(function* () {
      const report = yield* runCheck(root, { calls: 0, scope: "changed", sandbox });
      return report.rows.find((r) => r.id === "universal@2#" + rule);
    });
    const bad = yield* check(root, rule);
    expect(bad.diagnostics[0]?.observed).toContain("object-arguments");
    expect(bad.diagnostics[0]?.observed).toContain("empty");
    write(root, registry, "export const registry={rules:discover()}");
    expect((yield* check(root, rule)).result).toBe("gap");
    commit(root);

    write(root, registry, empty);
    const uncertain = yield* check(root, rule, "changed");
    expect(uncertain.result).toBe("gap");
    expect(uncertain.gaps).toEqual([expect.stringContaining("Base: ")]);
    expect((yield* row())?.state).toBe("inconclusive");

    write(
      root,
      registry,
      'import {rule} from "./rule";export const registry={rules:[rule]} as const satisfies Registry',
    );
    write(root, "checks/rule.ts", 'export const rule={name:"object-arguments"};');
    expect((yield* check(root, rule)).result).toBe("pass");
    const fixed = yield* check(root, rule, "changed");
    expect(fixed).toMatchObject({ result: "pass", covered: ["app"], gaps: [] });
    expect(yield* row()).toMatchObject({ state: "pass", complete: true, gaps: [] });
  },
);

scenario(
  "command, file and ast-grep claims use frozen declarations without running scripts",
  function* () {
    const text =
      "Enforced by `mise run lint`. Checked by `bun run verify`.\nVerified by `node checks/check.js`.\nast-grep `forbidden` rejects bad imports.";
    const root = yield* fixture({
      "tenet.toml": pack,
      [contractPath]: contract(text),
      "src/run.ts": "export {}",
    });
    const rule = "verifiable-enforcement";
    expect((yield* check(root, rule)).diagnostics).toHaveLength(4);
    write(root, "mise.toml", '[tasks.lint]\nrun="touch executed"');
    write(root, "package.json", '{"scripts":{"verify":"touch executed"}}');
    write(root, "checks/check.js", 'throw new Error("must not run")');
    write(
      root,
      "rules/forbidden.yaml",
      "id: forbidden\nlanguage: TypeScript\nrule: {pattern: test()}",
    );
    expect((yield* check(root, rule)).result).toBe("pass");
    expect(existsSync(join(root, "executed"))).toBeFalse();
  },
);

scenario(
  "coverage starts at three production files and accepts a nomination in the same capability",
  function* () {
    const rule = "canonical-example-coverage";
    const meta = "entries: {capabilities: [src/mail]}";
    const root = yield* fixture({
      "tenet.toml": pack,
      "package.json": '{"name":"app"}',
      [contractPath]: contract("", meta),
      "src/mail/index.ts": "export function send(){}",
      "src/mail/b.ts": "export {}",
      "src/mail/c.test.ts": "export {}",
    });
    commit(root);
    write(root, "src/mail/c.ts", "export {}");
    expect((yield* check(root, rule, "changed")).diagnostics).toHaveLength(1);
    write(
      root,
      contractPath,
      contract("", meta + "\nexample: {path: src/mail/index.ts, export: send, shape: function}"),
    );
    expect((yield* check(root, rule)).result).toBe("pass");
  },
);

scenario(
  "additive pack versions preserve each native target and downgrade loses authority",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("typescript@1", "universal@1"),
      "src/main.ts": "export {}",
      "tsconfig.json": "{}",
    });
    expect((yield* inventory(root)).plan.rows).toHaveLength(13);
    commit(root);
    write(root, "tenet.toml", config("typescript@2", "universal@2"));
    const current = yield* inventory(root);
    expect(current.plan.rows).toHaveLength(25);
    expect(current.plan.changes).toEqual([]);
    const probes = yield* open(current, sandbox);
    for (const tool of ["tsc", "oxfmt", "oxlint"])
      expect(probes.menu.targets.filter((t) => t.tool === tool)).toHaveLength(1);
    commit(root);
    write(root, "tenet.toml", config("typescript@1", "universal@1"));
    const downgrade = yield* inventory(root);
    expect(downgrade.plan.rows.filter((r) => r.removed)).toHaveLength(12);
    const p = yield* open(downgrade, sandbox);
    const failures = [];
    for (const t of p.menu.targets.filter((t) => t.tool === "universal@1#policy-authority"))
      failures.push(...(yield* p.await(t.id)).receipt.diagnostics);
    expect(failures.map((d) => d.subject).sort()).toEqual(["typescript@2", "universal@2"]);
  },
);
