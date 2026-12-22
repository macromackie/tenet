import { fixture, effectTest, write, committed } from "../fixture.ts";
import { config, inventory, open, target } from "../tools/probe.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { hotspots } from "../../src/check/maintenance/hotspots.ts";
import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { plan } from "../../src/contracts/index.ts";
import { lifecycleQuery } from "../../src/graph/operations/lifecycle.ts";
import { parser } from "../../src/graph/resolution/parser.ts";
import { capture } from "../../src/snapshot/index.ts";

const analyze = Effect.fnUntraced(function* (text: string, files: Record<string, string> = {}) {
  const root = yield* fixture({ "app.ts": text, ...files });
  const snapshot = (yield* capture(root, null)).head;
  const cache = yield* makeParseCache();
  const graph = yield* createGraph(snapshot, cache);
  const lifecycle = lifecycleQuery(parser(snapshot, cache));
  const profiles = yield* lifecycle("app.ts");
  expect(profiles.gaps).toEqual([]);
  expect(profiles).toBe(yield* lifecycle("app.ts"));
  return { graph, operations: profiles.value };
});

effectTest(
  "same-line nested callbacks contribute once and share only captured writes",
  function* () {
    const callbacks = "xs.map(x => { if (x) count++ });".repeat(82);
    const { operations } = yield* analyze(`
    import { Effect as E } from "effect";
    export const createData=E.fn("work")(function* () {
      let count = 0;
      ${callbacks}
      xs.map(x => xs.map(async y => {let count=0; if(x && y) count += await read()}));
      yield* E.forkScoped(task); yield* E.retry(task);
    })`);
    const [outer, ...inner] = operations;
    expect(outer).toMatchObject({
      owner: "createData",
      nestedCallables: 84,
      inclusiveBranches: 84,
      inclusiveAwaits: 1,
      conditionalSteps: 1,
      inclusiveYields: 2,
      sharedMutableBindings: 1,
      direct: { branches: 0, awaits: 0, parent: null },
    });
    expect(new Set(inner.map((f) => f.location.column)).size).toBeGreaterThan(81);
    expect(inner.at(-1)?.direct.parent).toBe(83);
    expect(inner.at(-2)?.sharedMutableBindings).toBe(0);
    expect(hotspots(operations).map((item) => item.reasons)).toEqual([["hidden-lifecycle"]]);
  },
);

effectTest("resolved generators own lifecycle sites and shadowed calls stay local", function* () {
  const { operations } = yield* analyze(`
    import * as E from "effect/Effect";
    import {addFinalizer as clean} from "effect/Effect";
    import {Effect as FX} from "effect";
    const claimImport=()=>FX.gen(function* () {
      if (a) if (b) {
        yield* E.acquireRelease(open, close); yield* FX.scoped(task);
        yield* E.forkChild(task); yield* E.retry(task);
        yield* E.catchTag("x", resume); yield* clean(close); yield* E.timeout(task, 1);
      }
    });
    function fake(FX,clean){return FX.gen(function* (){yield* FX.retry(task); clean(close)})}
    function* plain(){yield item; yield* other();}
    async function dispatch(x){switch(x){${Array.from(Array(15).keys(), (i) => "case " + i + ": return await f();").join("")}}}
  `);
  const [claim, body, fake, shadow, plain, flat] = operations;
  expect(claim?.lifecycle.map((site) => site.kind)).toEqual([
    "acquire-release",
    "scope",
    "fork",
    "retry",
    "catch",
    "finalizer",
    "timeout",
  ]);
  expect(body).toMatchObject({ owner: "claimImport", direct: { parent: 0 }, conditionalSteps: 7 });
  expect(fake?.lifecycle).toEqual([]);
  expect(shadow?.owner).not.toBe("fake");
  expect(plain).toMatchObject({ inclusiveYields: 1, lifecycle: [] });
  expect(flat).toMatchObject({ inclusiveBranches: 15, maxDecisionDepth: 1 });
  expect(hotspots(operations).map((c) => c.operation.owner)).toEqual(["claimImport"]);
});

effectTest(
  "growth can implicate direct private helpers without adding their branches",
  function* () {
    const source = `
    function transitive(x){if(x.phase==="start") run()}
    function helper(x){if(x.phase==="stop") transitive(x)}
    export function route(x){helper(x); helper(x)}
  `;
    const before = yield* analyze(source);
    const after = yield* analyze(source.replace("helper(x);", 'if(x.phase==="start") helper(x);'));
    expect(hotspots(after.operations)).toEqual([]);
    expect(hotspots(after.operations, before.operations)).toMatchObject([
      {
        operation: { owner: "route", inclusiveBranches: 1 },
        helpers: [{ owner: "helper" }],
        reasons: ["distributed-operation"],
      },
    ]);
  },
);

const flow = Effect.fnUntraced(function* (text: string, files: Record<string, string> = {}) {
  const { graph } = yield* analyze(text, files);
  const result = yield* graph.typescriptFacts("app.ts");
  expect(result.gaps).toEqual([]);
  if (!result.value) return yield* Effect.die("Missing TypeScript facts");
  return result.value;
});

effectTest(
  "two helper boundaries preserve normalized text through recursion and aliases",
  function* () {
    const facts = yield* flow(`
    function classifyManagedStoreError(failure: StoreError) {
      const normalized = failure.message.toLowerCase();
      return classifyByMessage(normalized)
    }
    const classifyByMessage = (normalized: string) => classifyResourceMessage(normalized);
    function classifyResourceMessage(normalized: string) {
      if (again) return classifyByMessage(normalized);
      const archived = normalized.includes("archived");
      if (!archived) return "unknown";
      return "agent_archived_error"
    }
  `);
    expect(facts.failureTests).toEqual([]);
    expect(facts.failureGaps).toEqual([]);
    expect(facts.failureDispatches).toHaveLength(1);
    const [site] = facts.failureDispatches;
    expect(site).toMatchObject({ line: 9, predicate: "includes" });
    expect(site?.provenance.map((p) => p.label)).toEqual([
      "failure",
      "message",
      "toLowerCase",
      "normalized",
      "classifyByMessage",
      "normalized",
      "classifyResourceMessage",
      "normalized",
      "includes",
      "archived",
      "decision",
    ]);
  },
);

effectTest("returned text and predicates flow only to matching controls", function* () {
  const facts = yield* flow(`
    const lower = (s) => s.trim().slice(1).replace("!", "").toUpperCase();
    const test = (s) => s ? /archived/.test(s) : false;
    const pick = (other, {reason: text}) => lower(text ?? "");
    try { read() } catch (caught) {
      const copy = caught;
      const clean = pick(user, copy);
      const allowed = test(clean);
      if (other && !allowed) stop();
      switch(lower(caught.message)){case "x": break}
      log(test(caught.message));
      if (test(lower(user.message))) stop();
      if (test(lower(caught.code))) stop();
      if (pick(caught, user) === "anything") stop();
    }
    retry({while: (failure:Error) => lower(failure.message) === "BAD"});
  `);
  expect(facts.failureGaps).toEqual([]);
  expect(facts.failureDispatches.map((site) => site.predicate).sort()).toEqual([
    "===",
    "switch",
    "test",
  ]);
});

effectTest(
  "named re-exports bind helper evidence and unresolved decisions remain uncertain",
  function* () {
    const facts = yield* flow(
      `
    import {isArchived as check} from "./index";
    function go(failure: Error) {
      if (check(failure.message.trim())) return 1;
      if (rules[key](failure.message)) return 2;
    }
  `,
      {
        "index.ts": 'export {match as isArchived} from "./match";',
        "match.ts": 'export function match(s: string) { return s.startsWith("archived") }',
      },
    );
    expect(facts.failureInputs).toEqual(["app.ts", "index.ts", "match.ts"]);
    expect(facts.failureDispatches).toMatchObject([{ path: "match.ts", predicate: "startsWith" }]);
    expect(facts.failureGaps).toHaveLength(1);
  },
);

effectTest(
  "diagnostics, shadowed helpers, typed codes and unrelated messages stay clean",
  function* () {
    const facts = yield* flow(`
    const format = s => s.trim().slice(0, 30);
    const classify = s => s.includes("bad") ? 1 : 0;
    const matches = s => s.includes("bad");
    function handle(err: Error, mail: Message, classify: Function) {
      const {message: raw}=err;
      const clean=format(raw.replace(/secret/g, ""));
      log(clean, clean.includes("x"));
      log(matches(clean));
      if (matches(format(mail.message))) return;
      render("Oops: " + clean);
      classify(clean);
      if (mail.message.toLowerCase().includes("archived")) return;
      if (err.code.toLowerCase() === "e_bad") return;
      { const raw = "other"; if (raw.toLowerCase() === "x") return }
    }
  `);
    expect(facts.failureDispatches).toEqual([]);
    expect(facts.failureGaps).toEqual([]);
  },
);

effectTest("only a nested decision reaches the dense hotspot threshold", function* () {
  const { operations } = yield* analyze(`
    function deep(){if(a) if(b) { ${"if(c) run();".repeat(8)} }}
    function flat(){${"if(c) run();".repeat(10)}}
  `);
  expect(hotspots(operations)).toMatchObject([
    {
      operation: { owner: "deep" },
      reasons: ["dense-decisions"],
    },
  ]);
});

effectTest("a moved predicate retains its allowance and another occurrence fails", function* () {
  const test = 'if (e.message.trim().includes("gone")) return 1;';
  const original = `try { perform() } catch(e) { ${test} }`;
  const root = yield* committed({
    "tenet.toml": config("universal@3"),
    "app.js": `function run(){ ${original} }`,
    "direct.ts": 'function decide(err: Error){if (err.message.startsWith("retry")) again()}',
  });
  write(root, "app.js", "\nfunction run(){ " + original.replace(test, test + test) + " }");
  const { project } = yield* inventory(root);
  const probes = yield* open({ project, plan: yield* plan(project) });
  const id = target(probes, "universal@3#stable-failure-dispatch");
  const { receipt } = yield* probes.await(id);
  expect(receipt.gaps).toEqual([]);
  expect(receipt.diagnostics).toMatchObject([{ location: { path: "app.js", line: 2 } }]);
  expect(receipt.inheritedDiagnostics?.map((d) => d.location?.path)).toEqual([
    "app.js",
    "direct.ts",
  ]);
  expect(receipt.diagnostics[0]?.anchor).toBe(receipt.inheritedDiagnostics?.[0]?.anchor);
});
effectTest(
  "Schema guards use import identities while namespace helpers retain dispatch evidence",
  function* () {
    const result = yield* flow(
      `
 import {Schema as S} from "effect";
 import * as schema from "effect/Schema";
 import * as policy from "./policy";
 const guard=S.is(Problem);
 function handle(error: Error) {
  if (guard(error) || schema.is(Other)(error) || policy.valid(error)) return;
  if (policy.retry(error.message)) again();
 }
 `,
      {
        "policy.ts":
          'import {is} from "effect/Schema"; export const valid=is(Problem);export function retry(reason){return reason.includes("retry");}',
      },
    );
    expect(result.failureGaps).toEqual([]);
    expect(result.failureDispatches).toMatchObject([{ path: "policy.ts", predicate: "includes" }]);
    const shadow = yield* flow(`
 import { Schema } from "effect";
 function handle(error:Error,Schema:any) {
   if (Schema.is(Problem)(error)) stop();
   if (handlers[key](error)) stop();
 }
 `);
    expect(shadow.failureGaps).toHaveLength(2);
  },
);
