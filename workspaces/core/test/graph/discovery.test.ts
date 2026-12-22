import { testRun } from "../../src/graph/automation/test-selection.ts";
import { graphAt, graphOf } from "./fixture.ts";
import { fixture, effectTest, write } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { capture } from "../../src/snapshot/index.ts";

effectTest("primitive discovery distinguishes indexed data, callbacks and dispatch", function* () {
  const graph = yield* graphOf({
    "app.ts": `export const rows=[{format:()=>1}];
    export function render(index,handlers){
      rows[index].format();
      handlers[index]();
      [1].map(handlers[index]);
      Bun.spawn(["true"]);
    }`,
  });
  const result = yield* graph.primitiveOperations("app.ts");
  expect(
    result.value?.operations.filter((o) => o.kind === "child-process").map((o) => o.line),
  ).toEqual([6]);
  expect(result.gaps.map((g) => g.split(":")[1])).toEqual(["4", "4", "5"]);
  expect((yield* graph.operations("app.ts")).gaps.join()).toContain("aggregate export");
});

effectTest("an escaped primitive invalidates the proof across modules and snapshots", function* () {
  const root = yield* fixture({
    "registry.ts": "export const tasks={run:()=>1};",
    "app.ts": 'import {tasks} from "./registry"; export function start(k){tasks[k].run()}',
  });
  const cache = yield* makeParseCache();
  const read = Effect.fnUntraced(function* () {
    const graph = yield* graphAt(root, cache);
    return (yield* graph.primitiveOperations("registry.ts")).gaps;
  });
  expect(yield* read()).toEqual([]);
  write(
    root,
    "registry.ts",
    'import {spawn} from "node:child_process";export const tasks={run:spawn};',
  );
  expect((yield* read()).join()).toContain("aggregate export");
  write(root, "registry.ts", "export const tasks={run:Bun.spawnSync};");
  expect((yield* read()).join()).toContain("aggregate export");
  write(root, "registry.ts", "export const tasks={run:eval};");
  expect((yield* read()).join()).toContain("aggregate export");
});

effectTest(
  "finite schema keys require an imported literal set with no primitive targets",
  function* () {
    const app =
      'import type {Op} from "./protocol"; export function run(api,op:typeof Op.Type){api[op]()}';
    const inspect = Effect.fnUntraced(function* (keys: string) {
      const graph = yield* graphOf({
        "app.ts": app,
        "protocol.ts":
          'import {Schema as S} from "effect";export const Op=S.Literals(' + keys + ");",
      });
      return yield* graph.primitiveOperations("app.ts");
    });
    const resolved = yield* inspect('["facts","imports"]');
    expect(resolved.gaps).toEqual([]);
    expect(resolved.value?.operations.map((o) => o.target)).toEqual(["api.facts", "api.imports"]);
    for (const keys of ['["facts","spawn"]', "other"])
      expect((yield* inspect(keys)).gaps.join()).toContain("dynamic member");
  },
);

effectTest(
  "Python subscript data stays local and callable aliases remain unresolved",
  function* () {
    const graph = yield* graphOf({
      "read.py": `def read(data):
    values = data["values"]
    return len(values)
def run(registry, key):
    fn = registry[key]
    alias = fn
    alias()
def repeat(registry, key):
    fn = registry[key]; fn()
`,
    });
    const result = yield* graph.primitiveOperations("read.py");
    expect(result.gaps.map((g) => g.split(":")[1])).toEqual(["5", "9"]);
  },
);

effectTest("examples follow selected reexports, callbacks and module initialization", function* () {
  const files = {
    "barrel.ts": 'export {safe, bad as launch} from "./tools";',
    "tools.ts": `export function safe(){return 1}
export function bad(){Bun.spawn(["false"])}
function init(){Bun.spawn(["true"])}
init();`,
  };
  const dormant = Effect.fnUntraced(function* (entry: string) {
    const modules = { "example.ts": entry, ...files };
    const graph = yield* graphOf(modules);
    const unused = yield* graph.deferred({
      path: "example.ts",
      files: new Set(Object.keys(modules)),
    });
    const result = yield* graph.primitiveOperations("tools.ts");
    return result.value?.operations.filter((op) => op.kind === "child-process").map(unused);
  });
  const prefix = 'import * as api from "./barrel"; ';
  expect(yield* dormant(prefix + "export const run=()=>api.safe()")).toEqual([true, false]);
  expect(yield* dormant(prefix + "export const run=()=>api.launch()")).toEqual([false, false]);
  expect(yield* dormant(prefix + "export const run=()=>register(api.launch)")).toEqual([
    false,
    false,
  ]);
  expect(yield* dormant(prefix + "export const run=k=>api[k]()")).toEqual([false, false]);
});

const runner = `import {deepStrictEqual} from "node:assert";
function suites(ctx){
 const {paths}=ctx;
 const workflows=paths.filter(p=>p.endsWith(".yml"));
 return [{command:["actionlint",...workflows]},{files:ctx.tests}];
}
function select(all,mode){
 switch(mode){case "":return all;default:return []}
}
function step(suite){
 let selected,argv;
 if("files" in suite){
   const flags=["--timeout",String(2000)];
   selected=[...suite.files].sort();
   argv=["bun","test",...flags,...selected.map(p=>"./"+p)];
 }
 return argv;
}
function plan(paths,mode=""){
 const tests=paths.filter(p=>p.endsWith(".test.ts"));
 const all=suites({paths,tests});
 const union=all.flatMap(s=>"files" in s?s.files:[]);
 deepStrictEqual(union.sort(),tests);
 const steps=select(all,mode).map(step);
 return steps;
}
plan(snapshot.glob("**/*"));`;

effectTest("a default suite plan expands only a checked union from the frozen tree", function* () {
  const commands = Effect.fnUntraced(function* (source: string) {
    const graph = yield* graphOf({
      "check.ts": source,
      "a.test.ts": "",
      "b.test.ts": "",
      "ci.yml": "",
    });
    const facts = yield* graph.automationFacts("check.ts");
    return facts.value?.commands.map((c) => c.argv);
  });
  const valid = yield* commands(runner);
  expect(valid?.[0]).toEqual(["actionlint", "ci.yml"]);
  expect(valid?.[1]?.slice(-2)).toEqual(["./a.test.ts", "./b.test.ts"]);
  const changedList = runner.replace("return [{command:", "workflows.pop();return [{command:");
  expect((yield* commands(changedList))?.[0]).not.toContain("ci.yml");
  for (const changed of [
    runner.replace('plan(snapshot.glob("**/*"))', 'plan(snapshot.glob("**/*"),"unit")'),
    runner.replace('plan(snapshot.glob("**/*"))', 'plan(snapshot.glob("**/*"),choose())'),
    runner.replace(
      'plan(snapshot.glob("**/*"))',
      'const mode="unit";plan(snapshot.glob("**/*"),mode)',
    ),
    runner.replace("return all;", "return all.slice(1);"),
    runner.replace("const steps=", "all.pop();const steps="),
    runner.replace("return steps;", "return steps.filter(keep);"),
    runner.replace("deepStrictEqual(union.sort(),tests);", ""),
    runner.replace("suite.files", "other.files"),
    runner.replace("snapshot.glob", "snapshot.read"),
    runner.replace('p.endsWith(".test.ts")', "unknown(p)"),
    runner.replace("argv=[", "selected.pop(); argv=["),
  ])
    expect((yield* commands(changed))?.[1]).not.toContain("./a.test.ts");
});

effectTest(
  "linked summaries invalidate path selections when the runner stays unchanged",
  function* () {
    const root = yield* fixture({ "check.ts": runner, "a.test.ts": "", "ci.yml": "" });
    const cache = yield* makeParseCache();
    const commands = Effect.fnUntraced(function* () {
      const snapshot = (yield* capture(root, null)).head;
      const graph = yield* createGraph(snapshot, cache);
      const facts = yield* graph.automationFacts("check.ts");
      return facts.value?.commands.map((command) => command.argv);
    });
    const original = yield* commands();
    write(root, "b.test.ts", "");
    write(root, "release.yml", "");
    const expanded = yield* commands();
    expect(original?.[0]).toEqual(["actionlint", "ci.yml"]);
    expect(original?.[1]).not.toContain("./b.test.ts");
    expect(expanded?.[0]).toContain("release.yml");
    expect(expanded?.[1]).toContain("./b.test.ts");
  },
);

effectTest(
  "copied commands are data while child processes and configured suites are invocations",
  function* () {
    const graph = yield* graphOf({
      "run.ts": `import {spawn as start} from "node:child_process";
      let argv; argv = [...clause.command];
      const copy = clause => ({command: [...clause.command], cmd: ["node","data.js"]});
      const suites = [{id:"check", job:"static", command:["node", script]}];
      Bun.spawn([bin, ...args]);
      Bun.spawn({cmd:["node","configured.js"], stdout:"inherit"});
      start("node", ["real.js"]);`,
    });
    const facts = yield* graph.automationFacts("run.ts");
    expect(facts.value?.commands.map((c) => c.argv)).toEqual([
      ["node", "$"],
      ["$", "$"],
      ["node", "configured.js"],
      ["node", "real.js"],
    ]);
  },
);

effectTest("workflow inputs require a complete frozen selection with no mutations", function* () {
  const source = `export function graph(paths) {
    const workflows = paths.filter(p => p.startsWith(".github/workflows/"));
    ok(workflows.length);
    const suites = [{id:"lint",job:"static",command:["actionlint",...workflows]}];
    return suites.map(compileStep);
  }`;
  const inspect = Effect.fnUntraced(function* (code: string, input: string) {
    const graph = yield* graphOf({
      "plan.ts": code,
      "runner.ts": 'import {graph} from "./plan";graph(' + input + ");",
      ".github/workflows/a.yml": "",
      ".github/workflows/b.yml": "",
      "other.yml": "",
    });
    return (yield* graph.automationFacts("plan.ts")).value?.commands[0]?.argv;
  });
  const all = 'snapshot.glob("**/*")';
  expect(yield* inspect(source, all)).toEqual([
    "actionlint",
    ".github/workflows/a.yml",
    ".github/workflows/b.yml",
  ]);
  expect(yield* inspect(source, "choose()")).toEqual(["actionlint", "$"]);
  for (const mutation of ["workflows.pop()", "adjust(workflows)"])
    expect(yield* inspect(source.replace("const suites", mutation + ";const suites"), all)).toEqual(
      ["actionlint", "$"],
    );
});

effectTest(
  "sorted suite commands require an intact membership proof and unchanged inputs",
  function* () {
    const source = runner
      .replace(
        "String(2000)];",
        'String(2000),"--max-concurrency="+n];flags.push("--parallel="+workers);',
      )
      .replace(
        'paths.filter(p=>p.endsWith(".test.ts"))',
        'paths.filter(p=>p.endsWith(".test.ts")).sort()',
      )
      .replace("const steps=select(all,mode).map(step);\n return steps;", "return all.map(step);");
    const run = Effect.fnUntraced(function* (code: string) {
      const graph = yield* graphOf({ "plan.ts": code, "b.test.ts": "", "a.test.ts": "" });
      const command = (yield* graph.automationFacts("plan.ts")).value?.commands.at(-1);
      if (!command) throw Error("missing test command");
      return testRun(command);
    });
    expect(yield* run(source)).toMatchObject({ include: ["./a.test.ts", "./b.test.ts"], gaps: [] });
    for (const change of [
      source.replace("all.map(step)", "all.slice(1).map(step)"),
      source.replace("union.sort()", "union.slice(1).sort()"),
      source.replace("argv=[", "selected[0]=other;argv=["),
      source.replace("argv=[", "mutate(selected);argv=["),
      source.replace("return all.map", "mutate(all);return all.map"),
      source.replace("suite.files", "suite.files.filter(keep)"),
      source.replace("--max-concurrency=", "--exclude="),
      source.replace("deepStrictEqual(union.sort(),tests);", ""),
    ])
      expect((yield* run(change))?.gaps.join()).toContain("dynamic test selection");
  },
);
