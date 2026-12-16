import { test, expect } from "bun:test";
import { Effect } from "effect";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { fixture } from "./driver.ts";
import { capture, fingerprint, type ChangeWindow } from "../../src/snapshot/index.ts";
import { createGraph, makeParseCache, type FileFacts } from "../../src/graph/index.ts";
import { cohesion } from "../../src/graph/cohesion.ts";
import { cochange } from "../../src/check/cochange.ts";
import { campaigns, rankCampaigns, type Candidate } from "../../src/check/campaigns.ts";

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
