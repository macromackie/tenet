import { expect } from "bun:test";
import { Effect } from "effect";
import { gitScenario } from "../fixture.ts";
import { impact } from "../../src/contracts/planning/change-impact.ts";
import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { DerivedSummaryStore } from "../../src/snapshot/index.ts";
import { SummaryFiles } from "../graph/summary-store.ts";

function contract(id: string, glob: string) {
  return `---\nid: ${id}\nkind: machine\nowner: team\ngoverns: ["${glob}"]\n---\n## Check {#check}\nVerify.`;
}

const baseDefs = [
  "let counter = 0;",
  "const helper = 1;",
  "export const alpha = helper;",
  "export const beta = 2;",
  "export const unused = 3;",
  "export function inc() { counter++; }",
  "export function read() { return counter; }",
].join("\n");

const seedBarrel = Effect.fnUntraced(function* (
  write: (path: string, content: string) => Effect.Effect<void, unknown>,
) {
  yield* write("defs.ts", baseDefs);
  yield* write("other.ts", "export const gamma = 4;");
  yield* write(
    "barrel.ts",
    'export { alpha, beta, inc, read } from "./defs.ts";\nexport { gamma } from "./other.ts";',
  );
  yield* write("use-alpha.ts", 'import { alpha } from "./barrel.ts"; export const a = alpha;');
  yield* write("use-beta.ts", 'import { beta } from "./barrel.ts"; export const b = beta;');
  yield* write("use-gamma.ts", 'import { gamma } from "./barrel.ts"; export const g = gamma;');
  yield* write("use-read.ts", 'import { read } from "./barrel.ts"; export const r = read();');
  yield* write("star-barrel.ts", 'export * from "./defs.ts";');
  yield* write("use-star.ts", 'import { beta } from "./star-barrel.ts"; export const s = beta;');
  yield* write("ns-user.ts", 'import * as defs from "./defs.ts"; export const n = defs.beta;');
  yield* write("ns-caller.ts", 'import { n } from "./ns-user.ts"; export const nc = n;');
  yield* write("dyn-user.ts", 'export const load = () => import("./defs.ts");');
});

const affected = Effect.fnUntraced(function* (root: string) {
  const project = yield* C.openProject({ root, base: null }, []);
  return (yield* impact(project, "changed")).attribution.affected;
});

gitScenario(
  "comment-only edits keep the edited file affected without expanding callers, while directive comments propagate",
  function* ({ root, write, commit }) {
    yield* write(".contracts/defs/CONTRACT.md", contract("defs", "defs/**"));
    yield* write(".contracts/app/CONTRACT.md", contract("app", "app/**"));
    yield* write("defs/a.ts", "export const alpha = 1;\n");
    yield* write("barrel.ts", 'export { alpha } from "./defs/a.ts";\n');
    yield* write(
      "app/use.ts",
      'import { alpha } from "../barrel.ts";\nexport const out = alpha;\n',
    );
    yield* commit();

    const project = C.openProject({ root, base: null }, []).pipe(
      Effect.provideService(DerivedSummaryStore, new SummaryFiles(root)),
    );
    const repeat = project.pipe(Effect.flatMap((p) => C.plan(p, "changed")));
    yield* write("defs/a.ts", "// bench comment\nexport const alpha = 1;\n");
    const commentProject = yield* project;
    expect((yield* impact(commentProject, "changed")).attribution.affected).toEqual(["defs/a.ts"]);
    const open = (p: C.ChecklistPlan) =>
      p.claims
        .filter((c) => c.disposition === "review")
        .map((c) => c.row)
        .sort();
    const comment = yield* C.plan(commentProject, "changed");
    expect(open(comment)).toEqual(["defs"]);
    expect(yield* repeat).toEqual(comment);

    yield* write("defs/a.ts", '/// <reference types="./extra" />\nexport const alpha = 1;\n');
    const directiveProject = yield* project;
    expect((yield* impact(directiveProject, "changed")).attribution.affected).toEqual([
      "app/use.ts",
      "barrel.ts",
      "defs/a.ts",
    ]);
    const directive = yield* C.plan(directiveProject, "changed");
    expect(open(directive)).toEqual(["app", "defs"]);
    expect(yield* repeat).toEqual(directive);
  },
);

gitScenario(
  "barrel symbol filtering prunes unrelated consumers while preserving real callers and conservative fallbacks",
  function* ({ root, write, commit }) {
    yield* seedBarrel(write);
    yield* commit();

    yield* write("defs.ts", baseDefs.replace("const helper = 1;", "const helper = 10;"));
    const helperEdit = yield* affected(root);
    for (const kept of [
      "barrel.ts",
      "use-alpha.ts",
      "star-barrel.ts",
      "use-star.ts",
      "ns-user.ts",
      "ns-caller.ts",
      "dyn-user.ts",
    ])
      expect(helperEdit).toContain(kept);
    for (const pruned of ["use-beta.ts", "use-gamma.ts", "use-read.ts"])
      expect(helperEdit).not.toContain(pruned);

    yield* write(
      "defs.ts",
      baseDefs.replace("export const unused = 3;", "export const unused = 9;"),
    );
    const unusedEdit = yield* affected(root);
    expect(unusedEdit).toContain("defs.ts");
    for (const pruned of ["barrel.ts", "use-alpha.ts", "use-beta.ts", "use-gamma.ts"])
      expect(unusedEdit).not.toContain(pruned);
  },
);

gitScenario(
  "shared mutable state, renamed exports, side effects and parse errors fall back soundly",
  function* ({ root, write, commit }) {
    yield* seedBarrel(write);
    yield* commit();

    yield* write("defs.ts", baseDefs.replace("counter++", "counter += 2"));
    const stateEdit = yield* affected(root);
    expect(stateEdit).toContain("use-read.ts");
    for (const pruned of ["use-alpha.ts", "use-beta.ts", "use-gamma.ts"])
      expect(stateEdit).not.toContain(pruned);

    yield* write("defs.ts", baseDefs.replace("export const alpha", "export const alpha2"));
    const renameEdit = yield* affected(root);
    expect(renameEdit).toContain("use-alpha.ts");
    expect(renameEdit).not.toContain("use-beta.ts");

    yield* write("defs.ts", baseDefs + "\nglobalThis.console.log(alpha);\n");
    const sideEffectEdit = yield* affected(root);
    expect(sideEffectEdit).toContain("use-alpha.ts");
    expect(sideEffectEdit).toContain("use-beta.ts");
    expect(sideEffectEdit).not.toContain("use-gamma.ts");

    yield* write("defs.ts", "export const alpha = (;");
    const brokenEdit = yield* affected(root);
    expect(brokenEdit).toContain("use-alpha.ts");
    expect(brokenEdit).toContain("use-beta.ts");
    expect(brokenEdit).toContain("use-gamma.ts");
  },
);

gitScenario(
  "editing a canonical example includes nominated examples without widening file rules to unrelated files",
  function* ({ root, write, commit }) {
    yield* write(
      "tenet.toml",
      'version = 1\n[pack]\nuse = ["universal@1", "typescript@2"]\n[policy]\nprofile = "strict"\n',
    );
    yield* write(
      ".contracts/mail/CONTRACT.md",
      '---\nid: mail\nkind: machine\nowner: team\ngoverns: ["src/**"]\nexample: src/example.ts\n---\n## Check {#check}\nVerify.',
    );
    yield* write("src/example.ts", "export function mail() { return 1; }\n");
    yield* write(
      "src/other.ts",
      "export function other(a: number, b: number, c: number) { return a + b + c; }\n",
    );
    yield* commit();

    yield* write("src/example.ts", "export function mail() { return 2; }\n");
    const project = yield* C.openProject({ root, base: null }, standards);
    const checklist = yield* C.plan(project, "changed");
    const subjectsFor = (clause: string) => {
      const claim = checklist.claims.find((c) => c.clause === clause && c.cell === "head/head");
      const set = checklist.sets.find((s) => s.id === claim?.subjects);
      return set?.members.map((m) => m.path) ?? [];
    };
    expect(subjectsFor("universal@1#file-ceiling")).toEqual(["src/example.ts"]);
    expect(subjectsFor("typescript@2#named-arguments")).toEqual(["src/example.ts"]);
    expect(subjectsFor("universal@1#canonical-examples")).toEqual(["src/example.ts"]);
  },
);

gitScenario(
  "property writes and nested mutators reach readers of shared state",
  function* ({ root, write, commit }) {
    const source = [
      "const state = { x: 0, n: { x: 0 }, list: [0] };",
      "export function setX() { state.x = 1; }",
      "export function setNested() { state.n.x = 1; }",
      "export function append() { state.list.push(1); }",
      "export function read() { return state.x + state.n.x + state.list.length; }",
      "export const other = 0;",
    ].join("\n");
    yield* write("state.ts", source);
    yield* write("reader.ts", 'import { read } from "./state"; export const value = read();');
    yield* write("other.ts", 'import { other } from "./state"; export const value = other;');
    yield* commit();

    for (const mutation of ["state.x = 1", "state.n.x = 1", "state.list.push(1)"]) {
      yield* write("state.ts", source.replace(mutation, mutation.replace("1", "2")));
      expect(yield* affected(root)).toEqual(["reader.ts", "state.ts"]);
    }
  },
);

gitScenario(
  "new routes review the direct target and retain deeper evidence on addition and removal",
  function* ({ root, write, commit }) {
    yield* write(".contracts/direct/CONTRACT.md", contract("direct", "a.ts"));
    yield* write(".contracts/deep/CONTRACT.md", contract("deep", "deep/**"));
    yield* write("deep/c.ts", "export const c = 1;");
    yield* write("deep/b.ts", 'import { c } from "./c"; export const b = c;');
    yield* write("a.ts", 'import { b } from "./deep/b"; export const a = b;');
    const original = "export const run = 0;";
    yield* write("main.ts", original);
    yield* commit();
    for (const body of ['import { a } from "./a"; export const run = a;', original]) {
      yield* write("main.ts", body);
      const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
      expect(plan.attribution?.affected).toEqual(["a.ts", "main.ts"]);
      expect(plan.attribution?.dependencies).toEqual(
        expect.arrayContaining(["deep/b.ts", "deep/c.ts"]),
      );
      expect(plan.claims.find((c) => c.row === "deep")?.disposition).toBe("unaffected");
      yield* commit();
    }
    yield* write("main.ts", 'import "./a"; export const run = 0;');
    yield* commit();
    yield* write("deep/c.ts", "export const c = 2;");
    expect(yield* affected(root)).toContain("main.ts");
    yield* commit();
    yield* write("main.ts", 'import "./missing"; export const run = 0;');
    expect(yield* affected(root)).toContain("deep/c.ts");
  },
);

gitScenario(
  "a nomination reopens only for its own code, dependencies or policy",
  function* ({ root, write, commit }) {
    yield* write(
      "tenet.toml",
      'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"\n',
    );
    const doc = (id: string) =>
      contract(id, "src/**").replace("kind:", "example: src/" + id + ".ts\nkind:");
    for (const id of ["a", "b"]) {
      yield* write(".contracts/" + id + "/CONTRACT.md", doc(id));
      yield* write(
        "src/" + id + ".ts",
        'import { n } from "./' + id + '-dep"; export const run = () => n;',
      );
      yield* write("src/" + id + "-dep.ts", "export const n = 1;");
    }
    yield* commit();
    const dependency = ["src/a-dep.ts", "src/a.ts"];
    const policy = ".contracts/a/CONTRACT.md";
    for (const [path, source, expected] of [
      ["src/a-dep.ts", "export const n = 2;", dependency],
      ["src/a.ts", "export const run = () => 2;", dependency],
      [policy, doc("a") + " Updated.", [policy, "src/a.ts"]],
    ] as const) {
      yield* write(path, source);
      const plan = yield* C.plan(yield* C.openProject({ root, base: null }, standards));
      const claim = (id: string) =>
        plan.claims.find((c) => c.id === C.exampleClaimId("head/head", id, "src/" + id + ".ts"));
      const paths = (id: string) => plan.paths.find((s) => s.id === claim(id)?.impact)?.paths;
      expect(claim("a")?.disposition).toBe("review");
      expect(paths("a")).toEqual(expected);
      expect(claim("b")?.disposition).toBe("unaffected");
      expect(paths("b")).toEqual([]);
      yield* commit();
    }
  },
);
