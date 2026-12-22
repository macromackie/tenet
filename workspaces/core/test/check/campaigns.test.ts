import { write } from "../fixture.ts";
import { opportunities } from "../../src/check/maintenance/opportunities.ts";
import { openProject } from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";

import { test, expect } from "bun:test";
import { Effect } from "effect";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { fixture } from "./driver.ts";
import { capture, fingerprint, type ChangeWindow } from "../../src/snapshot/index.ts";
import { createGraph, makeParseCache, type FileFacts } from "../../src/graph/index.ts";
import { cohesion } from "../../src/graph/resolution/cohesion.ts";
import { cochange } from "../../src/check/maintenance/cochange.ts";
import { campaigns, rankCampaigns, type Candidate } from "../../src/check/maintenance/campaigns.ts";

const inventory = Effect.fnUntraced(function* (root: string) {
  const { head } = yield* capture(root, null);
  const graph = yield* createGraph(head, yield* makeParseCache());
  const files: FileFacts[] = [];
  for (const path of head.glob("**/*.ts")) {
    const { value } = yield* graph.linked(path);
    if (value) files.push(value);
  }
  return { files, groups: (yield* cohesion(head, graph.linked)(".")).value };
});

test("runtime dependencies distinguish planning and calendars from unrelated name families", async () => {
  using repo = fixture((root) => {
    const write = (path: string, source: string) => writeFileSync(join(root, path + ".ts"), source);
    for (const family of ["planning", "calendars"]) {
      write("src/" + family + "-list", "import './" + family + "-query'; import './mail'");
      write("src/" + family + "-query", "import './" + family + "-data'; import './missing'");
      write("src/" + family + "-data", "export type Data = number");
    }
    write("src/planning-list.test", "import './planning-query'");
    write("src/planningExtra-view", "import './mail'");
    write("src/shared-a", "import type {B} from './shared-b'; import './mail'");
    write("src/shared-b", "export type B = number; import './mail'");
    write("src/shared-c", "import type {B} from './shared-b'; import './mail'");
    write("consumer", "import './src/planning-list'; import './src/planning-query'");
  });
  const { groups } = await Effect.runPromise(Effect.scoped(inventory(repo.root)));
  expect(groups.map((g) => g.family)).toEqual(["calendars", "planning"]);
  expect(groups[1]).toMatchObject({
    members: ["src/planning-data.ts", "src/planning-list.ts", "src/planning-query.ts"],
    internalEdges: 2,
    siblingEdges: 3,
    unresolvedEdges: 1,
    externalConsumers: 1,
  });
  expect(campaigns(groups).candidateCount).toBe(2);
});

function history(paths: string[][]): ChangeWindow {
  const commits = paths.map((row, i) => ({
    changes: row.map((path) => ({ path: "src/" + path + ".ts", added: 1, deleted: 0 })),
    parent: null,
    oid: String(i),
  }));
  return { head: "0", commits, partial: true, gaps: ["shallow"], digest: fingerprint(commits) };
}

test("only source-exclusive intersections support collision risk and broad churn is discounted", async () => {
  using repo = fixture((root) => {
    const write = (path: string, body: string) =>
      writeFileSync(join(root, "src", path + ".ts"), body);
    write(
      "ops",
      "import './catalog'; export function send(x: number) { if (x) return x; return 0 }",
    );
    write("catalog", "export const catalog = []");
    write("ui", "import './ops'");
    write("root", "import './ops'; import './ui'; export const app = 1");
  });
  const { files } = await Effect.runPromise(Effect.scoped(inventory(repo.root)));
  const window = history([
    ["ops", "catalog"],
    ["ops", "catalog"],
    ["ops", "ui"],
    ["ui"],
    ["missing"],
    ["ops", "ui", "root", "catalog", "mail", "other", "generated", "docs"],
  ]);
  const result = cochange(window, files);
  const ops = result.risks.find((r) => r.path === "src/ops.ts");
  expect(result).toMatchObject({ eligibleCommits: 5, broadCommits: 1, partial: true });
  expect(ops).toMatchObject({
    touchRate: 4 / 5,
    exposure: 3.5,
    collisionPairs: 2,
    fanIn: 2,
    fanOut: 1,
  });
  expect(ops?.coupling.find((c) => c.path === "src/ui.ts")?.coupling).toBe(2 / 3);
  expect(campaigns([], result).top.map((c) => c.subject)).toEqual(["src/ops.ts"]);
  const composition = cochange(
    history([
      ["root", "mail"],
      ["root", "ui"],
    ]),
    files,
  );
  expect(campaigns([], composition).candidateCount).toBe(0);
  expect(cochange(history([]), files).risks).toEqual([]);
});

function candidate(owner: string, severity: number): Candidate {
  return {
    kind: "lifecycle",
    owner,
    subject: owner,
    cause: "cleanup",
    families: ["lifetime"],
    consequence: false,
    severity,
    persistence: 1,
    exposure: 1,
    signals: [{ metric: "acquisitions", value: severity, denominator: null }],
    counterevidence: [],
    locations: [],
    invariant: "Each handle closes.",
    recommendation: "Scope cleanup.",
    completion: "Cancellation releases the handle.",
  };
}

test("ranking merges corroboration at the owner, preserves distinct causes and caps display at five", () => {
  const cases = [
    ...["a", "b", "c", "d", "e", "f"].map((key, i) => candidate(key, i)),
    { ...candidate("b", 0), families: ["history"] },
    { ...candidate("a", 0), cause: "double close", consequence: true },
  ];
  const ranked = rankCampaigns(cases);
  expect(ranked).toEqual(rankCampaigns(cases.reverse()));
  expect(ranked.candidateCount).toBe(7);
  expect(ranked.top.map((c) => c.subject)).toEqual(["a", "b", "f", "e", "d"]);
  expect(ranked.top[1]?.signals).toHaveLength(2);
  expect(new Set(ranked.ranked.map((c) => c.id)).size).toBe(7);
});

const assess = Effect.fnUntraced(function* (root: string) {
  const project = yield* openProject({ root, base: null }, standards);
  return yield* opportunities(project, history([]));
});

test("a runtime campaign keeps the whole component and the shortest witness, excluding type-only returns", async () => {
  using repo = fixture((root) => {
    write(root, "src/a/index.ts", "import '../b/index'; import '../c/index'; import '../d/index'");
    write(root, "src/b/index.ts", "import '../c/index'");
    write(root, "src/c/index.ts", "import '../a/index'");
    write(root, "src/d/index.ts", "import type {T} from '../a/index'");
    write(root, "src/main.ts", "import './a/index'");
  });
  const { top, ranked } = await Effect.runPromise(Effect.scoped(assess(repo.root)));
  expect(ranked.filter((c) => c.kind === "runtime-cycle")).toHaveLength(1);
  const cycle = top[0]?.cycle;
  expect(cycle?.members).toEqual(["src/a", "src/b", "src/c"]);
  expect(cycle?.witness).toEqual(["src/a", "src/c", "src/a"]);
  expect(cycle?.edges).toHaveLength(4);
  expect(cycle?.consumers).toEqual(["src/main.ts"]);
  expect(cycle?.edges).toContainEqual(cycle?.cut);
});

test("shared predicates rank once at their decision owner while independent decisions stay separate", async () => {
  using repo = fixture((root) => {
    write(
      root,
      "src/deployment-errors.ts",
      `export function retry(s:string) {
      if(s.includes("busy")) return true;
      return s.startsWith("delayed")
    }
    export function cancel(s:string){return s.includes("closed")}`,
    );
    for (let i = 0; i < 5; i++)
      write(
        root,
        "src/caller-" + i + ".ts",
        `import {retry,cancel} from "./deployment-errors";
      export function recover(error:Error) {
        if (retry(error.message)) return 1;
        if (cancel(error.message)) return 2;
      }`,
      );
  });
  const { ranked } = await Effect.runPromise(Effect.scoped(assess(repo.root)));
  const failures = ranked.filter((c) => c.kind === "failure-ownership");
  expect(failures.map((c) => c.subject).sort()).toEqual([
    "src/deployment-errors.ts#cancel",
    "src/deployment-errors.ts#retry",
  ]);
  for (const c of failures) expect(new Set(c.locations.map((l) => l.path)).size).toBe(6);
});

test("private predicate chains converge at the shared failure classifier", async () => {
  using repo = fixture((root) => {
    write(
      root,
      "src/deployment-errors.ts",
      `function missing(s:string) { return s.includes("not found") }
       function vault(s:string) { return s.includes("vault") && missing(s) }
       function blocked(s:string) { return s.includes("blocked") }
       function classify(s:string) {
         if (vault(s)) return 1;
         if (blocked(s)) return 2;
         if (s.includes("busy")) return 3;
         return 0
       }
       export function recover(error:Error) {return classify(error.message)}
       export function retry(error:Error) {return classify(error.message) === 3}`,
    );
  });
  const { ranked } = await Effect.runPromise(Effect.scoped(assess(repo.root)));
  const failures = ranked.filter((c) => c.kind === "failure-ownership");
  expect(failures.map((c) => c.subject)).toEqual(["src/deployment-errors.ts#classify"]);
  const evidence = failures[0]?.locations ?? [];
  expect(evidence.map((l) => l.line)).toEqual(expect.arrayContaining([1, 2, 3, 7]));
});

test("the first screen spans kinds while inventory preserves rank and all decision owners", () => {
  const suggestions = Array.from({ length: 8 }, (...[, i]) => ({
    ...candidate("cap" + i, i),
    kind: "capability" as const,
    families: ["a", "b", "c"],
  }));
  const cases = [
    ...suggestions,
    candidate("cleanup", 1),
    { ...candidate("dispatch", 0), kind: "failure-ownership" as const, consequence: true },
  ];
  const { top, ranked } = rankCampaigns(cases);
  expect(ranked).toHaveLength(10);
  expect(top[0]?.subject).toBe("dispatch");
  expect(new Set(top.map((c) => c.kind)).size).toBe(3);
  expect(top).toHaveLength(5);
});
