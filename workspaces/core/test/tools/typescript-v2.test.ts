import { expect } from "bun:test";
import { Effect, Schema } from "effect";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { check } from "../check/driver.ts";
import { openProject, plan } from "../../src/contracts/index.ts";
import { standards, ProbeReceipt } from "../../src/tools/index.ts";
import { commit } from "./declared.ts";
import {
  config,
  fake,
  fixture,
  inventory,
  memory,
  open,
  output,
  scenario,
  target,
  write,
} from "./probe.ts";

const prefix = "typescript@2#";
const stable = "universal@3#stable-failure-dispatch";
const packs = config("typescript@2");
const sandbox = fake(({ argv }) =>
  Effect.succeed(output(argv[0] === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : "")),
);
const settings = '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}';

const inspect = Effect.fnUntraced(function* (text: string, name = "google-token.ts") {
  const policy = config("typescript@2", "universal@3");
  const root = yield* fixture({ "tenet.toml": policy, [name]: text });
  const probes = yield* open(yield* inventory(root), sandbox);
  return Effect.fnUntraced(function* (rule: string) {
    const { receipt } = yield* probes.await(target(probes, rule === stable ? rule : prefix + rule));
    expect(receipt.gaps).toEqual([]);
    return receipt.diagnostics;
  });
});

scenario(
  "owned signatures include Effect operations, constructors, methods and flags",
  function* () {
    const bad = yield* inspect(`
 import { Effect as Fx } from "effect";
 type Flag=boolean;
 function approveDevice(id:string,key:string){}
 const send=Fx.fn("send")(function*(owner:string,device:string){});
 const load=Fx.fnUntraced(function*(ctx:DomainContext,id:string,lock?:boolean){});
 class Client {constructor(private id:string,private key:string){} handle(a,b){return call(a,b)}}
 function compare(a,b){return call(a,b)}
 function onInput(retry=false){}
 function allowed(flag:Flag){}
 function choose(mode:"safe"|"fast"){}
 `);
    const args = yield* bad("named-arguments");
    expect(args.map((d) => d.observed.split(" ")[0])).toEqual([
      "approveDevice",
      "send",
      "load",
      "constructor",
      "handle",
      "compare",
    ]);
    const flags = yield* bad("named-options");
    const names = flags.map((d) => d.observed.split(" ")[0]);
    expect(names).toEqual(["load", "onInput", "allowed", "choose"]);
    const clean = yield* inspect(`
 import type {Handler} from "sdk";
 const listen:Handler=(event,ctx)=>run(event,ctx);
 function approveDevice({id,key}:Input){}
 function load(ctx:DomainContext,id:string){}
 function run(context:ContextType,input:Input){}
 function set(policy:Policy){}
 function sum(a,b){return a+b}
 function first(...items:string[]){}
 function sortByName(a,b){return a.name.localeCompare(b.name)}
 items.toSorted(sortByName); items.map((item,index)=>show(item,index));
 class Client extends Parent {override handle(a,b){}}
 `);
    expect(yield* clean("named-arguments")).toEqual([]);
    expect(yield* clean("named-options")).toEqual([]);
  },
);

scenario("ordinary components, Effect operations and route-independent names", function* () {
  const bad = yield* inspect(
    `
 import {Effect as E} from "effect";
 export const Button=()=> <div/>;
 function run():E.Effect<void>{return task()}
 const read=()=>E.succeed(1);
 function start(){const input=1;return E.succeed(input)}
 export default function (){}
 `,
    "GoogleToken.tsx",
  );
  expect(yield* bad("function-form")).toHaveLength(5);
  expect((yield* bad("filename-grammar"))[0]?.guidance).toContain("google-token.tsx");
  const clean = yield* inspect(`
 import {Effect as E} from "effect";
 export function Button(){return null}
 const read=E.fn("read")(function*(){});
 const privateOp=E.fnUntraced(function*(){});
 const closure:Reader=()=>1;
 const factory=()=>()=>1;
 const wrapper=memo(()=>null);
 `);
  expect(yield* clean("function-form")).toEqual([]);
  expect(yield* clean("filename-grammar")).toEqual([]);
});

scenario("Mechane failure prose and unchecked decoder output require typed evidence", function* () {
  const bad = yield* inspect(`
 function decode(response:Response){return response.json() as User}
 const y=<User>raw; foo!.bar(); const z=<const>[1];
 function status(failure:UploadFailure){
   const normalized = failure.message.toLowerCase();
   classifyByMessage(normalized);
   if(failure.reason.includes("exceeds the allowed size"))return 413;
   const {message:text}=failure;
   if(true === /bad/.test(text))return 400;
   switch(failure.message){case "gone":return 404}
 }
 function classifyByMessage(s){return classifyResourceMessage(s)}
 function classifyResourceMessage(s){if(s.includes("archived")) return "agent_archived_error"}
 `);
  expect(yield* bad("assertion-containment")).toHaveLength(4);
  expect(yield* bad("typed-failures")).toHaveLength(3);
  const findings = yield* bad(stable);
  expect(findings).toHaveLength(1);
  expect(findings[0]?.observed).toMatch(
    /message.*toLowerCase.*classifyByMessage.*classifyResourceMessage.*includes/u,
  );
  const clean = yield* inspect(`
 import {Schema as S} from "effect";
 const x=S.decodeUnknownSync(User)(raw) as User;
 const value={ok:true} as const satisfies Result; const b=!x?.name;
 function status(failure:UploadFailure,mail:Chat){
   log(failure.reason); if(mail.message.includes("hi"))return 202;
   render(failure.message.trim().replace(/secret/g,"").slice(0,20));
   return failure._tag==="PayloadTooLarge"?413:400;
 }
 `);
  expect(yield* clean("assertion-containment")).toEqual([]);
  expect(yield* clean("typed-failures")).toEqual([]);
  expect(yield* clean(stable)).toEqual([]);
});

const changed = Effect.fnUntraced(function* (root: string, base: string | null = null) {
  const project = yield* openProject({ root, base }, standards);
  return { project, plan: yield* plan(project) };
});

scenario(
  "line shifts preserve identity, added casts and inputs, moves and regrowth fail",
  function* () {
    const old = "export function approveDevice(a,b){return a as User}";
    const root = yield* fixture({ "tenet.toml": packs, "src/device.ts": old });
    const original = commit(root);
    const store = memory().store;
    const probe = Effect.fnUntraced(function* (rule: string, base: string | null = null) {
      const p = yield* open(yield* changed(root, base), sandbox, store);
      return (yield* p.await(target(p, prefix + rule))).receipt;
    });
    const assertions = "assertion-containment";
    write(root, "src/device.ts", "\n\n" + old.replace("return", "a as User; return"));
    const added = yield* probe(assertions);
    expect(added.result).toBe("fail");
    expect(added.diagnostics).toHaveLength(1);
    expect(added.inheritedDiagnostics).toHaveLength(1);
    expect(
      Schema.is(ProbeReceipt)({
        ...added,
        inheritedDiagnostics: added.diagnostics.map((d) => ({ ...d, subject: "elsewhere" })),
      }),
    ).toBeFalse();
    const inherited = yield* probe("named-arguments");
    expect(inherited).toMatchObject({ result: "pass", diagnostics: [], gaps: [] });
    expect(inherited.inheritedDiagnostics).toHaveLength(1);
    write(root, "src/device.ts", old.replace("a,b", "a,b,c").replace("a as User", "b as User"));
    expect((yield* probe("named-arguments")).result).toBe("fail");
    expect((yield* probe(assertions)).result).toBe("fail");
    commit(root);
    write(root, "src/device.ts", old.replace(" as User", ""));
    expect((yield* probe("named-arguments")).result).toBe("pass");
    commit(root);
    write(root, "src/device.ts", "\n" + old);
    expect((yield* probe(assertions)).result).toBe("fail");
    expect((yield* probe(assertions, original)).result).toBe("pass");
    renameSync(join(root, "src/device.ts"), join(root, "src/renamed.ts"));
    expect((yield* probe("named-arguments")).result).toBe("fail");
  },
);

scenario("partial HEAD coverage keeps both inspection gaps visible", function* () {
  const root = yield* fixture({
    "tenet.toml": packs,
    "src/main.ts": "export function main(){}",
    "src/device.ts": "export function old(",
  });
  commit(root);
  write(root, "src/main.ts", "export function start(){}");
  write(root, "src/device.ts", "export function current(");
  const probes = yield* open(yield* changed(root), sandbox);
  const { receipt } = yield* probes.await(target(probes, prefix + "named-arguments"));
  expect(receipt).toMatchObject({ result: "gap", covered: ["src/main.ts"], diagnostics: [] });
  expect(receipt.gaps.some((g) => g.startsWith("Base: "))).toBeTrue();
  expect(receipt.gaps.some((g) => !g.startsWith("Base: "))).toBeTrue();
});

scenario("first adoption seals inherited debt and only blocks the new violation", function* () {
  const old = Array.from(Array(200).keys(), (i) => "function old" + i + "(a,b){}").join("\n");
  const root = yield* fixture({
    ".gitignore": ".tenet/\n",
    "tenet.toml": config("typescript@1"),
    "tsconfig.json": settings,
    "src/device.ts": old,
  });
  commit(root);
  write(root, "tenet.toml", packs);
  write(root, "src/device.ts", old + "\nfunction approveDevice(id,key){}");
  const run = (scope: "changed" | "all" = "changed", fresh = false) =>
    check(root, { calls: 0, sandbox, scope, fresh });
  const first = yield* run();
  const rule = prefix + "named-arguments";
  expect(first.rows.find((r) => r.id === rule)?.state).toBe("fail");
  const baseline = first.claims.find((c) => c.row === rule && c.cell === "head/base");
  expect(baseline).toMatchObject({ state: "pass", complete: true });
  expect(first.exit, JSON.stringify(first.gaps)).toBe(1);
  expect(first.findings.map((f) => f.observed.split(" ")[0])).toEqual(["approveDevice"]);
  expect(first.advisories.join()).toContain("200 inherited");
  const warm = yield* run();
  const fresh = yield* run("changed", true);
  expect(warm.replayedFrom).toBe(first.run);
  for (const result of [warm, fresh]) {
    expect(result.exit).toBe(first.exit);
    expect(result.gaps).toEqual([]);
    expect(result.findings.map((f) => f.fingerprint)).toEqual(
      first.findings.map((f) => f.fingerprint),
    );
    expect(result.advisories).toEqual(first.advisories);
  }
  write(root, "src/device.ts", old + "\nfunction approveDevice(input:Input){}");
  const fixed = yield* run();
  expect(fixed.exit, JSON.stringify(fixed.gaps)).toBe(0);
  expect(fixed.findings).toEqual([]);
  expect(fixed.rows.find((r) => r.id === rule)).toMatchObject({ state: "pass", complete: true });
  expect(fixed.advisories.join()).toContain("200 inherited");
  const all = yield* run("all");
  expect(all.findings).toHaveLength(200);
  expect(all.exit).toBe(1);
  commit(root);
  write(root, "src/device.ts", old + "\nfunction approveDevice(id,key){}");
  const regrowth = yield* run();
  expect(regrowth.exit).toBe(1);
  expect(regrowth.findings.map((f) => f.observed)).toEqual(first.findings.map((f) => f.observed));
});

scenario("one flag produces one actionable finding supported by both rule receipts", function* () {
  const root = yield* fixture({
    "tenet.toml": packs,
    "tsconfig.json": settings,
    "src/login.ts": "export function login(id:string,lock:boolean){}",
  });
  const result = yield* check(root, { calls: 0, sandbox, scope: "changed" });
  expect(result.findings).toHaveLength(1);
  expect(result.findings[0]?.confirmedBy).toHaveLength(2);
  expect(result.findings[0]?.rows).toEqual([prefix + "named-arguments", prefix + "named-options"]);
  const missing = yield* check(root, { calls: 0, sandbox, scope: "changed", base: "unavailable" });
  expect(missing.exit, JSON.stringify(missing.findings)).toBe(2);
  expect(missing.gaps.map((g) => g.reason).join()).toContain("merge base");
  const clean = missing.rows.find((r) => r.id === prefix + "typed-failures");
  expect(clean?.state).toBe("inconclusive");
  expect(clean?.gaps.map((g) => g.reason).join()).toContain("merge base");
});

scenario("canonical examples must clear inherited signatures before certification", function* () {
  const old = "export function run(a,b){}";
  const root = yield* fixture({
    "tenet.toml": config("universal@1", "typescript@2"),
    "tsconfig.json": settings,
    ".contracts/api/CONTRACT.md":
      '---\nid: api\nkind: function\nowner: team\ngoverns: ["src/**"]\nexample: {path: src/main.ts, export: run, shape: function}\n---\n## API {#shape}\nFollow this shape.',
    "src/main.ts": old,
  });
  commit(root);
  const example = Effect.fnUntraced(function* () {
    const p = yield* open(yield* changed(root), sandbox);
    return (yield* p.await(target(p, "universal@1#canonical-examples"))).receipt;
  });
  write(root, "src/main.ts", "\n" + old);
  const inherited = yield* example();
  expect(inherited.result).toBe("gap");
  expect(inherited.gaps.join()).toContain(prefix + "named-arguments");
  write(root, "src/main.ts", "export function run({a,b}:Input){}");
  const clean = yield* example();
  expect(clean.result, JSON.stringify(clean.gaps)).toBe("pass");
});
