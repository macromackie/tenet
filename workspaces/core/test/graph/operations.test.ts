import { graphAt } from "./fixture.ts";
import { fixture, effectTest, write } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { capture } from "../../src/snapshot/index.ts";

const operations = Effect.fnUntraced(function* (
  source: string,
  files: Record<string, string> = {},
) {
  const root = yield* fixture({ "app.ts": source, ...files });
  const graph = yield* graphAt(root);
  return yield* graph.operations("app.ts");
});

effectTest("only global disposal symbols resolve computed calls", function* () {
  const calls = "value[Symbol.dispose](); value[Symbol.asyncDispose]();";
  expect((yield* operations("export {};" + calls)).gaps).toEqual([]);
  const shadow = yield* operations("function run(Symbol) {" + calls + "}");
  expect(shadow.gaps.filter((g) => g.includes("dynamic member binding"))).toHaveLength(2);
});

effectTest(
  "nested literal exports preserve data through wrappers, aliases and spreads",
  function* () {
    const result = yield* operations(`
    const domain = "example.org";
    const defaults = { isEnabled: false, maxContentTokens: 0 };
    export const WEB_TOOLS_DISABLED = {
      ...defaults, allowedDomains: [], blockedDomains: undefined, fallback: null
    } as const satisfies Settings;
    export const catalog = [WEB_TOOLS_DISABLED, { urls: [\`https://\${domain}\`] }] as const;
    export default [...catalog, -1];
  `);
    expect(result.gaps).toEqual([]);
    expect(result.value?.exports.map((row) => row.exportedName)).toContain("catalog.1.urls.0");
  },
);

effectTest("computed keys and imported status literals resolve through a barrel", function* () {
  const result = yield* operations(
    `
    import { HttpStatusCode } from "./records";
    export const ErrorFamily = { Forbidden: "forbidden", Conflict: "conflict" } as const;
    export const FAMILY_STATUS = {
      [ErrorFamily.Forbidden]: HttpStatusCode.Forbidden,
      [ErrorFamily.Conflict]: HttpStatusCode.Conflict
    } as const;
    export const status = FAMILY_STATUS[key];
  `,
    {
      "records.ts": 'export { HttpStatusCode } from "./status";',
      "status.ts": "export const HttpStatusCode = { Forbidden: 403, Conflict: 409 } as const;",
    },
  );
  expect(result.gaps).toEqual([]);
  expect(result.value?.exports.map((row) => row.exportedName)).toContain("FAMILY_STATUS.forbidden");
});

effectTest("plain indexed reads and fixed capture positions need no callable origin", function* () {
  const result = yield* operations(`
    import { Option } from "effect";
    const TABLE = { ok: "ready", fail: "failed" } as const;
    const label = TABLE[key];
    export { label };
    TABLE[key].trim();
    const LINE = 2;
    export function read(captures, fields, key) {
      const text = fields[key];
      if (typeof text === "string" && text.length > 0) return text.length;
      return Option.fromNullishOr(captures[LINE]);
    }
  `);
  expect(result.gaps).toEqual([]);
});

effectTest("indexed data arguments and property reads need no callable origin", function* () {
  const result = yield* operations(`
    import { catalog, pathParams } from "@exo/protocol";
    import { Schema } from "effect";
    export function page(rows, limit, key) {
      const items = rows.slice(0, limit);
      return key(items[items.length - 1]!);
    }
    export const params = id => pathParams(catalog[id].path);
    export async function resolve({ environment }, name) {
      const binding = environment[name];
      if (!Schema.is(SecretBinding)(binding)) return null;
      return [name, await secretCache.read(binding)] as const;
    }
  `);
  expect(result.gaps).toEqual([]);
});

effectTest("dynamic calls and module exports still require a callable origin", function* () {
  const result = yield* operations(`import * as mod from "node:fs";
    export function run(handlers, name, drivers, k) {
      handlers[name]();
      new handlers[name]();
      handlers[name]\`query\`;
      const fn = mod[k];
      fn();
      const db = drivers[k];
      db.unsafe(input);
    }
    export const x = mod[key];
  `);
  const lines = (message: string) =>
    result.gaps.filter((g) => g.includes(message)).map((g) => Number(g.split(":")[1]));
  expect(lines("unsupported dynamic callee (dynamic member)")).toEqual([3, 4, 5, 7, 9]);
  expect(lines("dynamic member binding")).toEqual([3, 4, 5, 6, 8, 11]);
});

effectTest("only callback positions require a callable origin for parameter lookups", function* () {
  const result = yield* operations(`export function visit(items, handlers, key) {
    const item = items[key];
    const fn = handlers[key];
    apply(item, fn);
    items.map(handlers[key]);
    function apply(value, callback) { callback(value); }
  }`);
  expect(result.gaps.map((gap) => gap.split(":")[1])).toEqual(["3", "5"]);
});

effectTest("a method name alone cannot prove an indexed receiver is inert", function* () {
  const result = yield* operations(`export function read(objects, key, words: readonly string[]) {
    const labels = { ok: "ready", fail: "failed" };
    const label = labels[key];
    label.toUpperCase();
    objects[key].get();
    words[key]?.startsWith("-");
    process.env[key]?.trim();
  }`);
  expect(
    result.gaps.filter((g) => g.includes("dynamic member binding")).map((g) => g.split(":")[1]),
  ).toEqual(["5"]);
});

effectTest("a warm parse rechecks the imported values behind an unchanged lookup", function* () {
  const root = yield* fixture({
    "app.ts": 'import { table } from "./table"; export const label = table[key]; label.trim();',
    "table.ts": 'export const table = { ready: "ready" };',
  });
  const cache = yield* makeParseCache();
  const before = yield* graphAt(root, cache);
  expect((yield* before.operations("app.ts")).gaps).toEqual([]);
  write(root, "table.ts", "export const table = { ready: fetch };");
  const { head } = yield* capture(root, null);
  const warm = yield* createGraph(head, cache);
  const fresh = yield* createGraph(head, yield* makeParseCache());
  const changed = yield* warm.operations("app.ts");
  expect(changed.gaps.join()).toContain("unresolved aggregate export label");
  expect(changed.gaps.join()).toContain("unsupported dynamic callee (dynamic member)");
  expect(changed).toEqual(yield* fresh.operations("app.ts"));
});

effectTest("dynamic dispatch keeps known hazards and respects lexical aliases", function* () {
  const result = yield* operations(`const handlers = { run: eval, send: fetch };
    handlers[name](input);
    function later() { action(); }
    const action = handlers[name];
    export const read = (key) => globalThis[key];
    const label = fields[key];
    function shadow(label) { label(); }
  `);
  expect(result.value?.operations.map((op) => op.kind)).toEqual([
    "eval",
    "network",
    "call",
    "call",
  ]);
  expect(result.gaps.map((gap) => gap.split(":")[1])).toEqual(["2", "4", "5"]);
});

effectTest("dynamic calls, constructors, tags and callable arguments retain gaps", function* () {
  const result = yield* operations(`export function run(handlers, name) {
    const fn = handlers[name];
    const alias = fn;
    alias();
    new fn();
    fn\`query\`;
    handlers[name]();
    const callback = handlers[other];
    register(callback);
    register(handlers[name]);
    register(handlers[name].unsafe);
  }`);
  for (const line of [4, 5, 6, 7])
    expect(
      result.gaps.some((g) => g.includes("app.ts:" + line + ":") && g.includes("callee")),
    ).toBeTrue();
  for (const line of [2, 7, 8, 10, 11])
    expect(
      result.gaps.some(
        (g) => g.includes("app.ts:" + line + ":") && g.includes("dynamic member binding"),
      ),
    ).toBeTrue();
});

effectTest("exports cannot hide unknown values, functions or hazardous imports", function* () {
  const result = yield* operations(
    `
    import * as fs from "node:fs";
    import { codes } from "./codes";
    const handlers = { run() {}, save: fs.writeFileSync };
    export { handlers };
    export const nested = [{ run: () => 1 }];
    export const api = { fs };
    export const selected = handlers[name];
    export const catalog = { ...family("app", ops) };
    export const dynamic = { item: build() };
    export const status = { bad: codes.bad };
    export const danger = { alias: eval };
    export const table = { [key]: "unknown" };
  `,
    { "codes.ts": "export const codes = { bad: () => 403 };" },
  );
  for (const name of [
    "handlers",
    "nested",
    "api",
    "selected",
    "catalog",
    "dynamic",
    "status",
    "danger",
    "table",
  ]) {
    expect(
      result.gaps.some((g) => g.includes("unresolved aggregate export " + name)),
      name,
    ).toBeTrue();
  }
  expect(result.value?.exports).toContainEqual(
    expect.objectContaining({ exportedName: "handlers.save", sourceModule: "node:fs" }),
  );
});

effectTest("mutation and cycles invalidate a data table even through an alias", function* () {
  const result = yield* operations(`
    const data = { ready: true };
    const alias = data;
    alias.run = fetch;
    export { data };
    export const cycle = {};
    cycle.self = cycle;
    export const list = [];
    list.push(eval);
    export const table = {};
    Object.assign(table, { action: fetch });
  `);
  expect(result.gaps.join()).toContain("unresolved aggregate export data");
  expect(result.gaps.join()).toContain("unresolved aggregate export cycle");
  expect(result.gaps.join()).toContain("unresolved aggregate export list");
  expect(result.gaps.join()).toContain("unresolved aggregate export table");
});
effectTest(
  "transitive aggregate proofs follow immutable values and reject unsafe leaves",
  function* () {
    const app = 'import {catalog} from "./catalog"; export const names={catalog};';
    const files = {
      "catalog.ts": 'import {code} from "./barrel"; export const catalog=Object.freeze({code});',
      "barrel.ts": 'export {code} from "./status";',
    };
    const check = (source: string) => operations(app, { ...files, "status.ts": source });
    expect((yield* check("export const code={ok:200} as const;")).gaps).toEqual([]);
    for (const source of [
      "export const code={ok:eval};",
      "export const code={ok:1};code.ok=fetch;",
      'import {names} from "./app";export const code={names}',
    ]) {
      expect((yield* check(source)).gaps.join()).toContain("unresolved aggregate export names");
    }
  },
);

effectTest("static CommonJS and bound imports retain their operation identity", function* () {
  const evidence = yield* operations(
    `
 export {}; const {launch}=require("./wrapper.cjs");
 const call=launch.bind(null);
 call("task");
 `,
    { "wrapper.cjs": 'const cp=require("node:child_process"); module.exports={launch:cp.spawn};' },
  );
  expect(evidence.gaps).toEqual([]);
  expect(evidence.value?.operations.map((o) => o.kind)).toContain("child-process");
  const dynamic = yield* operations(
    'const cp=require("node:child_process"); exports[key]=cp.spawn; cp[key]();',
  );
  expect(dynamic.gaps.join()).toContain("CommonJS");
  expect(dynamic.gaps.join()).toContain("dynamic member");
});
