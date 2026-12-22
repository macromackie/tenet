import { makeParseCache } from "../../src/graph/index.ts";
import { expect } from "bun:test";
import { effectTest, fixture, write } from "../fixture.ts";
import { graphOf, graphAt } from "./fixture.ts";

effectTest(
  "catalog constructors preserve data proofs across modules and projections",
  function* () {
    const graph = yield* graphOf({
      "helpers.ts": `import { Schema } from "effect";
      export const operation = <T,>(spec:T) => spec;
      export function wrap(value){return {items:[value]}}
      export const Page = item => Schema.Struct({ items: Schema.Array(item) });
      export const settings = {defaults: {limit: 5}, labels:["ok"]};`,
      "barrel.ts": 'export * from "./helpers";',
      "app.ts": `import { Schema as S } from "effect";
      import {operation as op, wrap, settings, Page} from "./barrel";
      const identity = x => x;
      const id = S.String.check(S.isPattern(/abc/));
      export const catalog = {list:op({...settings.defaults, input:S.Struct({id}),
        output:Page(id), example:identity([settings.labels[0]])}), nested:wrap(123)};`,
    });
    expect((yield* graph.operations("app.ts")).gaps).toEqual([]);
  },
);

effectTest("story metadata retains known components and scanned play functions", function* () {
  const graph = yield* graphOf({
    "demo.stories.tsx": `function View({label}) {return <div>{label}</div>}
      const meta = {title:"Demo",component:View} satisfies Meta<typeof View>;
      export default meta;
      const rows = [{name:"ok"}];
      export const Ready = {args:{rows}, play: async ({canvas})=>{
        await expect(canvas.getByRole("alert")).toBeVisible()
      }};`,
    "other.ts": "export const escape=eval;",
  });
  expect((yield* graph.operations("demo.stories.tsx")).gaps).toEqual([]);
});

effectTest("opaque arguments and escaped primitives never earn aggregate proofs", function* () {
  const graph = yield* graphOf({
    "helpers.ts": `export const wrap = x=>x; export const bad = x=>({x,run:eval});`,
    "app.stories.tsx": `import {wrap,bad} from "./helpers";
      import {spawn} from "node:child_process";
      export const unknown={play:handler};
      export const computed={args:wrap({x:table[key]})};
      export const escaped={run:wrap(spawn)};
      export const raw={run:wrap(sqlDriver.$queryRawUnsafe)};
      export const tainted={x:bad(1)};
      export const wrapped=wrap({handler:spawn});
      export const mutated={nested:{label:"ok"}}; const alias=mutated.nested;alias.run=eval;
      export const indirect={play:()=>eval};
      export const direct={play:()=>{eval(code);spawn(cmd);sql.unsafe(text)}};`,
  });
  for (const query of [graph.operations, graph.primitiveOperations]) {
    const result = yield* query("app.stories.tsx");
    for (const name of [
      "unknown",
      "computed",
      "escaped",
      "raw",
      "tainted",
      "wrapped",
      "mutated",
      "indirect",
    ])
      expect(result.gaps.join()).toContain("aggregate export " + name);
    expect(result.value?.operations.filter((o) => o.kind !== "call").map((o) => o.kind)).toEqual([
      "eval",
      "child-process",
      "raw-sql",
    ]);
  }
});

effectTest("discovery limits escaped values to connected runtime modules", function* () {
  const graph = yield* graphOf({
    "safe.ts": "export const table={run:()=>1};",
    "consumer.ts": 'import {table} from "./safe"; export function run(k){table[k].run()}',
    "bad.ts": "export const handlers={run:eval};",
    "linked.ts":
      'import {handlers} from "./bad";export const table={run:()=>1}; handlers.run(code)',
  });
  expect((yield* graph.primitiveOperations("safe.ts")).gaps).toEqual([]);
  expect((yield* graph.primitiveOperations("linked.ts")).gaps.join()).toContain(
    "aggregate export table",
  );
});

effectTest(
  "a warm caller loses the proof when an imported identity starts leaking a primitive",
  function* () {
    const root = yield* fixture({
      "app.ts": 'import {define} from "./helpers"; export const registry={a:define({ok:true})}',
      "helpers.ts": "export function define(spec){return spec}",
    });
    const cache = yield* makeParseCache();
    const before = yield* graphAt(root, cache);
    expect((yield* before.operations("app.ts")).gaps).toEqual([]);
    write(root, "helpers.ts", "export function define(spec){return {spec,run:eval}}");
    const warm = yield* (yield* graphAt(root, cache)).operations("app.ts");
    expect(warm.gaps.join()).toContain("aggregate export registry");
    expect(warm).toEqual(yield* (yield* graphAt(root)).operations("app.ts"));
  },
);

effectTest(
  "a static projection can be proven without granting a dynamic sibling the same trust",
  function* () {
    const graph = yield* graphOf({
      "app.ts": `import {config} from "./config";
      export const known={labels:config.ui.labels};
      export const dynamic={handler:config[key]};
      export const selected={handler:config.run};`,
      "config.ts": "export const config={ui:{labels:['ok']},run:eval};",
    });
    const result = yield* graph.operations("app.ts");
    expect(result.gaps.join()).not.toContain("aggregate export known");
    expect(result.gaps.join()).toContain("aggregate export dynamic");
    expect(result.gaps.join()).toContain("aggregate export selected");
  },
);
