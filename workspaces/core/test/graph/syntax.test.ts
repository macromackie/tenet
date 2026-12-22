import { graphAt } from "./fixture.ts";
import { createGraph, makeParseCache, stronglyConnected } from "../../src/graph/index.ts";
import { capture, fingerprint } from "../../src/snapshot/index.ts";
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { scenario, effectTest } from "../fixture.ts";

scenario(
  "one parse binds independent symbol IDs, roles and positions across paths and views",
  function* ({ root, write }) {
    const text = "export const emoji = '😃'; export function run(){ return emoji }";
    for (const path of ["src/mod.ts", "test/mod.ts", "x.tsx", "x.js", "x.d.ts"])
      yield* write(path, text);
    const cache = yield* makeParseCache();
    const graph = yield* graphAt(root, cache);
    const [a, b] = yield* Effect.all([graph.facts("src/mod.ts"), graph.facts("test/mod.ts")], {
      concurrency: 2,
    });
    expect(cache.size).toBe(1);
    const left = a.value?.symbols[1],
      right = b.value?.symbols[1];
    if (!left || !right) return yield* Effect.die("Missing declarations");
    expect(a.value).toMatchObject({ role: { role: "production" } });
    expect(b.value).toMatchObject({ role: { role: "test" } });
    expect(left.id).not.toBe(right.id);
    expect(left.column).toBe(text.indexOf("function") + 1);
    expect(right.path).toBe("test/mod.ts");
    for (const path of ["x.tsx", "x.js", "x.d.ts"]) yield* graph.metrics(path);
    expect(cache.size).toBe(4);
    yield* write("other.ts", text);
    const next = yield* graphAt(root, cache);
    expect((yield* next.facts("other.ts")).value).toMatchObject({ path: "other.ts" });
    expect(cache.size).toBe(4);
    expect(yield* Effect.flip(graph.source("../invalid"))).toMatchObject({
      _tag: "GraphInvalidError",
    });
  },
);

scenario(
  "literal search returns every frozen occurrence after 1,000 and local sizes survive a missing import",
  function* ({ root, write }) {
    yield* write("a.ts", "import './generated/out';\nexport function name(){\n return 1\n}\n");
    yield* write("log", "needle\n".repeat(1023));
    const graph = yield* graphAt(root);
    yield* write("log", "changed");
    expect((yield* graph.search("needle")).value.at(-1)).toEqual({
      path: "log",
      line: 1023,
      column: 1,
    });
    expect((yield* graph.search("missing")).value).toEqual([]);
    expect((yield* graph.metrics("a.ts")).value?.symbols[0]?.lines).toBe(3);
    expect((yield* graph.metrics("a.ts")).gaps).toEqual([]);
    expect((yield* graph.linked("a.ts")).gaps.length).toBeGreaterThan(0);
    expect((yield* graph.closure(["a.ts"])).value.candidates).toContain("generated/out.ts");
  },
);

scenario(
  "metrics count physical source lines and inclusive function spans at both ceilings",
  function* ({ root, write }) {
    for (const extra of [0, 1]) {
      const body = "  // body\n".repeat(48 + extra);
      const text = "export function run(){\n" + body + "}\n" + "// outside\n".repeat(250);
      yield* write("limit" + extra + ".ts", text);
    }
    const graph = yield* graphAt(root);
    for (const extra of [0, 1]) {
      const sizes = yield* graph.sizeFacts("limit" + extra + ".ts");
      const { value } = yield* graph.metrics("limit" + extra + ".ts");
      if (!value) throw new Error("Missing metrics for ceiling fixture");
      expect(sizes.value).toEqual({ lines: value.lines, symbols: value.symbols });
      expect(value.complexity).toHaveLength(1);
      expect(value.lines).toBe(300 + extra);
      expect(value.symbols[0]?.lines).toBe(50 + extra);
    }
  },
);

scenario(
  "postgres factories and transaction scopes preserve raw SQL provenance",
  function* ({ root, write }) {
    yield* write("driver.ts", 'export { default as connect } from "postgres"');
    yield* write(
      "database.ts",
      `
import postgres from "postgres";
import {connect} from "./driver";
import {SQL} from "bun";
import { Database } from "bun:sqlite";
const sql = postgres(url);
sql.unsafe(statement);
sql.begin(async tx => {
  const nested = tx;
  await nested["savepoint"]("point", async sp => {
    const {unsafe: run} = sp;
    run(statement);
  });
  tx["unsafe"](statement);
});
const db = connect(url);
db.unsafe(statement);
new SQL().unsafe(statement);
const sqlite = new Database();
sqlite.exec(statement);
postgres.unsafe(statement);
prisma.$queryRawUnsafe(statement);
prisma.$executeRaw(statement);
`,
    );
    const graph = yield* graphAt(root);
    const { value, gaps } = yield* graph.operations("database.ts");
    expect(value?.operations.filter((o) => o.kind === "raw-sql").map((o) => o.line)).toEqual([
      7, 12, 14, 17, 18, 20, 21, 22, 23,
    ]);
    expect(gaps).toEqual([]);
  },
);

scenario(
  "conventional sql.unsafe excludes shadowed objects and parameterized queries",
  function* ({ root, write }) {
    yield* write(
      "ordinary.ts",
      `sql.unsafe(text);
    { const sql = {unsafe(){},raw(){}}; sql.unsafe(text); sql.raw(text); }
    function check(sql, postgres) { sql.unsafe(text); postgres.unsafe(text); }
    /hello/.exec(text); const rx = /sql/; rx.exec(text);
    db.query(text,values); client.execute(text, values);
    const postgres = {unsafe() {}}; postgres.unsafe(text);
    const driver = { begin(fn) {} }; driver.begin(sql => sql.unsafe(text));
  `,
    );
    const graph = yield* graphAt(root);
    const { value } = yield* graph.operations("ordinary.ts");
    expect(value?.operations.filter((o) => o.kind !== "call").map((o) => [o.line, o.kind])).toEqual(
      [[1, "raw-sql"]],
    );
  },
);

test("folder components include isolated nodes and exclude edges outside the projection", () => {
  const edges = new Map([
    ["services", ["web"]],
    ["web", ["services", "other"]],
    ["other", ["web"]],
  ]);
  expect(stronglyConnected({ nodes: ["web", "services", "alone"], edges })).toEqual([
    ["alone"],
    ["services", "web"],
  ]);
});

scenario(
  "manifest dependencies exclude peers and optional packages while preserving existing resolution",
  function* ({ root, write }) {
    yield* write(
      "app/package.json",
      JSON.stringify({
        name: "app",
        private: true,
        bin: { start: "./src/start.ts" },
        main: "./index.ts",
        dependencies: { required: "1", alsoOptional: "1" },
        peerDependencies: { peer: "1" },
        optionalDependencies: { extra: "1", alsoOptional: "1" },
        devDependencies: { dev: "1" },
      }),
    );
    yield* write("cli/package.json", '{"bin":"main.js"}');
    yield* write("broken/package.json", '{"bin":{"run":42}}');
    const graph = yield* graphAt(root);
    const { value, gaps } = yield* graph.packages(".");
    expect(value.find((p) => p.id === "app")).toMatchObject({
      private: true,
      isPrivateHost: false,
      bin: ["app/src/start.ts"],
      entries: ["app/index.ts"],
      manifestDependencies: ["alsoOptional", "required"],
      runtimeDependencies: ["alsoOptional", "extra", "peer", "required"],
    });
    expect(value.find((p) => p.root === "cli")?.bin).toEqual(["cli/main.js"]);
    expect(gaps.join()).toContain("broken/package.json");
  },
);

scenario(
  "raw driver methods require provenance, including typed and destructured receivers",
  function* ({ root, write }) {
    yield* write(
      "db.ts",
      `import pg from "postgres";
import knex from "knex";
import {SQL as Driver} from "bun";
const client=knex(config);
client.raw(text);
function run(sql: pg.Sql){sql.unsafe(text)}
pg(url).begin(({unsafe: run})=>run(text));
Driver.unsafe(text);
const {unsafe: send}=new Driver();
send(text);
pg.exec(text);
sqlite.exec(text); db.raw(text); SQL.unsafe(text); other.unsafe(text);
`,
    );
    const graph = yield* graphAt(root);
    const { value } = yield* graph.operations("db.ts");
    expect(value?.operations.filter((o) => o.kind === "raw-sql").map((o) => o.line)).toEqual([
      5, 6, 7, 8, 10, 11,
    ]);
  },
);

scenario(
  "a path alias can re-export a postgres constructor without promoting a local lookalike",
  function* ({ root, write }) {
    yield* write("tsconfig.json", '{"compilerOptions":{"paths":{"@db":["./driver.ts"]}}}');
    yield* write(
      "driver.ts",
      'export {default as open} from "postgres"; export function other(){return {unsafe(){}}}',
    );
    yield* write(
      "app.ts",
      `import {open,other} from "@db";
    const sql=open(url);
    sql.begin(tx=>tx.unsafe(statement));
    other().unsafe(statement);
  `,
    );
    const graph = yield* graphAt(root);
    const { value } = yield* graph.operations("app.ts");
    expect(value?.operations.filter((o) => o.kind === "raw-sql").map((o) => o.target)).toEqual([
      "postgres.unsafe",
    ]);
  },
);

effectTest("both syntax limits evict the least recently read program", function* () {
  for (const limits of [{ maxEntries: 2 }, { maxUnits: 4 }]) {
    const cache = yield* makeParseCache(limits);
    const read = (text: string) => cache.parse("x.ts", fingerprint(text), "typescript", text);
    const [first, second] = yield* Effect.all([read("aa"), read("bb")]);
    yield* read("aa");
    yield* read("cc");
    expect(yield* read("aa")).toBe(first);
    expect(yield* read("bb")).not.toBe(second);
  }
});

scenario("eviction preserves facts and AST queries", function* ({ root, write }) {
  for (let i = 0; i < 80; i++)
    yield* write(i + ".ts", "export function f(){ return " + i + " as number }");
  const view = (yield* capture(root, null)).head;
  const cache = yield* makeParseCache({ maxEntries: 3 });
  const graph = yield* createGraph(view, cache);
  const first = yield* graph.facts("0.ts");
  for (const path of view.glob("**/*")) yield* graph.metrics(path);
  expect(cache.size).toBe(3);
  expect(yield* graph.facts("0.ts")).toBe(first);
  expect((yield* graph.typescriptFacts("0.ts")).value?.assertions).toHaveLength(1);
  const large = yield* makeParseCache();
  const fresh = yield* createGraph(view, large);
  for (const path of view.glob("**/*")) yield* fresh.metrics(path);
  expect(large.size).toBe(80);
  expect(yield* graph.metrics("0.ts")).toEqual(yield* fresh.metrics("0.ts"));
  expect(yield* graph.typescriptFacts("0.ts")).toEqual(yield* fresh.typescriptFacts("0.ts"));
});

scenario(
  "overloads have one runtime target and local classifiers do not execute SQL",
  function* ({ root, write }) {
    yield* write(
      "app.ts",
      `
    import { health } from "./health";
    import doc from "./manual.md" with {type:"text"};
    export const data={doc};
    function rawSql(target: string) { return target === "sql"; }
    rawSql(health("ok"));
    database.rawSql("select 1");
  `,
    );
    yield* write("manual.md", "hello");
    yield* write(
      "health.ts",
      `
      export function health(value: string): string;
      export function health(value: number): string;
      export function health(value: string | number) { return String(value); }
    `,
    );
    const graph = yield* graphAt(root);
    const result = yield* graph.operations("app.ts");
    expect(result.gaps).toEqual([]);
    expect(
      result.value?.operations.filter((op) => op.kind === "raw-sql").map((op) => op.callee),
    ).toEqual(["database.rawSql"]);
  },
);
