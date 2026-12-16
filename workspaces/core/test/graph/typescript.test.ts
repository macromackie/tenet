import { expect } from "bun:test";
import { Effect, Schema } from "effect";
import { createGraph, makeParseCache, TypeScriptFacts } from "../../src/graph/index.ts";
import { capture } from "../../src/snapshot/index.ts";
import { fixture, scenario } from "../tools/probe.ts";

const project = Effect.fnUntraced(function* (files: Record<string, string>) {
  const root = yield* fixture(files);
  const cache = yield* makeParseCache();
  const graph = yield* createGraph((yield* capture(root, null)).head, cache);
  return { graph, cache };
});
const facts = Effect.fnUntraced(function* (text: string, files: Record<string, string> = {}) {
  const { graph } = yield* project({ "app.ts": text, ...files });
  const { value, gaps } = yield* graph.typescriptFacts("app.ts");
  expect(gaps).toEqual([]);
  if (!value) return yield* Effect.die("Missing TypeScript facts");
  return value;
});

scenario(
  "facts reuse the parse, freeze spans, and distinguish invalid inputs from unsupported files",
  function* () {
    const { graph, cache } = yield* project({
      "app.ts": "const a = '🙂'; const b = value as Box;",
      "other.rs": "fn foo() {}",
      "bad.ts": "const = ;",
    });
    expect(cache.size).toBe(0);
    yield* graph.facts("app.ts");
    const first = yield* graph.typescriptFacts("app.ts");
    expect(first).toBe(yield* graph.typescriptFacts("app.ts"));
    expect(cache.size).toBe(1);
    expect(Schema.is(TypeScriptFacts)(first.value)).toBeTrue();
    expect(Object.isFrozen(first.value?.assertions[0])).toBeTrue();
    expect(first.value?.assertions).toMatchObject([
      { path: "app.ts", line: 1, column: 27, kind: "as" },
    ]);
    expect((yield* graph.typescriptFacts("other.rs")).value).toBeNull();
    expect((yield* graph.typescriptFacts("bad.ts")).gaps.length).toBeGreaterThan(0);
    expect((yield* graph.typescriptFacts("absent.ts")).gaps.length).toBeGreaterThan(0);
    expect((yield* Effect.flip(graph.typescriptFacts("../app.ts")))._tag).toBe("GraphInvalidError");
  },
);

scenario(
  "owned parameter facts separate positional flags from domain objects and context pairs",
  function* () {
    const { functions } = yield* facts(`
    type Flag=boolean; type Mode="fast"|"safe";
    declare function erased(a:string,b:number):void;
    function load(id:string):void;
    function load(this:Client,ctx:DomainContext,id:string){}
    const save = function ({name}:Input,lock:Flag,mode?:Mode, retry=false,policy?:Policy){};
    const add=(a,b)=>a+b;
    const compare=(a,b)=>process(a)-b;
    class Client extends Base {
      constructor(readonly id:string, private flag:boolean){super()}
      override handle(a,b){}
      run(...names:string[]){}
    }
    const obj={send(a,b){}};
  `);
    const get = (name: string) => functions.find((f) => f.name === name);
    expect(functions.map((f) => f.name)).toEqual([
      "load",
      "save",
      "add",
      "compare",
      "constructor",
      "handle",
      "run",
      "send",
    ]);
    expect(get("load")).toMatchObject({ contextFirst: true, parameterCount: 2 });
    expect(get("save")?.parameters.map((p) => p.optionLike)).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
    expect(get("save")?.parameters[0]).toMatchObject({ destructured: true });
    expect(get("save")?.parameters[2]).toMatchObject({ literalUnion: true, optional: true });
    expect(get("save")?.parameters[3]).toMatchObject({ boolean: true, hasDefault: true });
    expect(get("constructor")?.parameters[1]).toMatchObject({ boolean: true });
    expect(get("handle")?.override).toBeTrue();
    expect(get("run")?.parameters[0]).toMatchObject({ rest: true });
    expect(get("send")).toMatchObject({ form: "method", owned: true });
    expect(get("add")).toMatchObject({ binaryPrimitive: true });
    expect(get("compare")).toMatchObject({ binaryPrimitive: false });
  },
);

scenario(
  "imported Effect bodies are owned while ordinary callbacks and shadowed wrappers are not",
  function* () {
    const { functions } = yield* facts(`
    import {Effect as Fx} from "effect";
    import {fnUntraced as wrap} from "effect/Effect";
    export const submit=Fx.fn("submit")(function* (id,key){});
    const read=wrap(function* (id){});
    function typed():Fx.Effect<void>{return compute()}
    const work=()=>Fx.succeed(1);
    const hook:Handler=(a,b)=>a;
    list.sort((a,b)=>a-b); list.map((el,i)=>el+i);
    function scope(Fx){ const local=Fx.fn("fake")((a,b)=>a); }
    export default (x,y)=>x;
  `);
    const get = (name: string) => functions.find((f) => f.name === name);
    expect(get("submit")).toMatchObject({
      owned: true,
      exported: true,
      form: "Effect.fn",
      parameterCount: 2,
    });
    expect(get("read")).toMatchObject({ owned: true, exported: false, form: "Effect.fnUntraced" });
    expect(get("typed")?.returnsEffect).toBeTrue();
    expect(get("work")?.returnsEffect).toBeTrue();
    expect(get("hook")?.typed).toBeTrue();
    expect(get("default")).toMatchObject({ form: "arrow", topLevel: true, exported: true });
    expect(functions.filter((f) => !f.owned && f.callback).map((f) => f.comparator)).toEqual([
      true,
      false,
      false,
    ]);
    expect(get("local")).toBeUndefined();
  },
);

scenario("only unchecked assertions and non-null expressions need containment", function* () {
  const { assertions } = yield* facts(`
    const x=response.json() as User; const y=<User>raw; const z=obj!.value;
    const good={ok:true} as const satisfies Result; const b=!x?.value; class C { field!:number }
  `);
  expect(assertions.map((a) => a.kind)).toEqual(["as", "angle", "non-null"]);
});

scenario("typed failure tests and complexity count the same control decisions", function* () {
  const { graph } = yield* project({
    "app.ts": `
    function classify(failure: UploadFailure, mail: Notification){
      if(failure.reason.includes("exceeds the allowed size"))return 1;
      const copy=failure; const {reason: why}=copy;
      if(!why.endsWith("invalid") || /^bad/.test(why))return 2;
      if(failure._tag==="TooLarge" || failure.code==="E_PARSE")return 3;
      if(mail.message.includes("hello"))return 4;
      try { perform() } catch(caught) {
        const text=caught.message;
        if(text.startsWith("bad") && text.match(/bad/))return 5;
        switch(caught.message){case "invalid":return 6}
        /foo/.exec(text) && retry();
        console.log(text, text.includes("only logged"));
        return "failed"===text ? 1 : 2;
      }
    }
    retry({while: (err:Error)=>err.message.includes("timeout")});
    function clean(err:Chat){if(err.message.match(/foo/))return true}
    function shadow(error:Error) { {const error={message:""}; if(error.message.includes("x"))return;} }
  `,
  });
  const result = yield* graph.typescriptFacts("app.ts");
  expect(result.value?.failureTests.map((x) => x.predicate)).toEqual([
    "includes",
    "endsWith",
    "test",
    "startsWith",
    "match",
    "switch",
    "exec",
    "===",
    "includes",
  ]);
  const metrics = yield* graph.metrics("app.ts");
  expect(metrics.value?.complexity.map((f) => f.messageSwitches)).toEqual([8, 1, 0, 0]);
});

scenario(
  "imports record consumed names and retain forwarding without inventing consumers",
  function* () {
    const { moduleUsage } = yield* facts(`
    import run,{go as act, unused, forward, type Shape} from "./lib";
    import * as ns from "./ns";
    function f(unused:Shape){run();act();ns.alpha();ns["beta"]();return unused}
    const {gamma:g}=ns; const o={unused:0}; o.unused;
    export {forward as pass};
    export {default as alias} from "./lib";
    export * from "./other"; export * as api from "./ns";
  `);
    expect(moduleUsage.imports.map((i) => [i.local, i.names])).toEqual([
      ["run", ["default"]],
      ["act", ["go"]],
      ["unused", []],
      ["forward", []],
      ["Shape", ["Shape"]],
      ["ns", ["alpha", "beta", "gamma"]],
    ]);
    expect(moduleUsage.exports.map((e) => [e.name, e.specifier, e.imported])).toEqual([
      ["pass", "./lib", "forward"],
      ["alias", "./lib", "default"],
      ["*", "./other", "*"],
      ["api", "./ns", "*"],
    ]);
  },
);

scenario(
  "registries follow imports and aliases, preserving empty and indeterminate rule sets",
  function* () {
    const { moduleUsage } = yield* facts(
      `
    import {rule as check} from "./barrel";
    const active=[check, { id: "second" }, "third"] as const;
    export const checks={rules: active} as const satisfies Registry;
    export const empty={rules: []};
    export default {rules: build()};
  `,
      {
        "barrel.ts": 'export {default as rule} from "./rule"',
        "rule.ts": 'const name="object-arguments"; export default {name} as const;',
      },
    );
    expect(moduleUsage.registries.map((r) => [r.name, r.rules])).toEqual([
      ["checks", ["object-arguments", "second", "third"]],
      ["empty", []],
      ["default", null],
    ]);
  },
);

scenario("comparator and callback exceptions follow lexical bindings", function* () {
  const { functions } = yield* facts(`
    import type {Handler} from "sdk";
    function order(a,b){return rank(a)-rank(b)}
    list.toSorted(order);
    function nested(){const order=(a,b)=>log(a,b)}
    const handler:Handler=(first,second)=>log(first,second);
    let assigned; assigned=function(a,b){ return log(a,b) };
  `);
  expect(functions.filter((f) => f.name === "order").map((f) => f.comparator)).toEqual([
    true,
    false,
  ]);
  expect(functions.find((f) => f.name === "handler")).toMatchObject({ typed: true, owned: false });
  expect(functions.find((f) => f.name === "assigned")).toMatchObject({
    owned: true,
    form: "function",
    parameterCount: 2,
  });
});

scenario(
  "a forwarded registry keeps its static rules and a cycle proves no rule names",
  function* () {
    const { moduleUsage } = yield* facts(
      `
    export {default as checks} from "./standards";
    import {bad} from "./cycle";
    export const pack={rules:[bad]};
  `,
      {
        "standards.ts": 'const rules=["one"]; export default {rules} as const;',
        "cycle.ts": 'export {bad} from "./cycle"',
      },
    );
    expect(moduleUsage.registries.map((r) => [r.name, r.rules])).toEqual([
      ["checks", ["one"]],
      ["pack", null],
    ]);
  },
);

scenario("local measurements separate structural decisions and delegated suspension", function* () {
  const { graph } = yield* project({
    "app.ts": `function* run(x){ yield 1; yield* start(); if (x && a && b) yield* next() }
const list = [() => 1, () => 2];
async function route(x){switch(x){case 1: await a(); break; default: await b()}}`,
  });
  const scores = (yield* graph.metrics("app.ts")).value?.complexity;
  expect(scores?.[0]).toMatchObject({
    branches: 3,
    maxDepth: 3,
    weightedNesting: 6,
    logicalBranches: 2,
    decisionDepth: 1,
    delegatedYields: 2,
    delegatedYieldsInBranches: 1,
    awaits: 0,
    parent: null,
  });
  expect(scores?.slice(1, 3).map((s) => s.column)).toEqual([15, 24]);
  expect(scores?.[3]).toMatchObject({
    switchCases: 2,
    branches: 2,
    awaitsInBranches: 2,
    decisionDepth: 1,
    delegatedYields: 0,
  });
});
