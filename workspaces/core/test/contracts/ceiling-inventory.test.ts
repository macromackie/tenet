import { expect } from "bun:test";
import { Effect } from "effect";
import { renameSync, rmSync, truncateSync } from "node:fs";
import { join } from "node:path";
import { openProject, plan } from "../../src/contracts/index.ts";
import { measure } from "../../src/contracts/policy/ceiling-adoption.ts";
import { effectiveRequirement } from "../../src/contracts/policy/requirements.ts";
import { DerivedSummaryStore } from "../../src/snapshot/index.ts";
import { standards } from "../../src/tools/index.ts";
import { functionBody, gitScenario, scenario } from "../fixture.ts";
import { SummaryFiles } from "../graph/summary-store.ts";
import { config } from "../tools/probe.ts";

gitScenario(
  "warm ceiling inventories preserve debt on moves and reject copies and regrowth",
  function* ({ root, write, commit }) {
    yield* write("tenet.toml", config("universal@1"));
    yield* write(
      ".contracts/size/CONTRACT.md",
      '---\nid: api\nkind: package\nowner: team\ngoverns: ["*.ts"]\n---\n## Size {#size}\nStay small.',
    );
    yield* write("a.ts", functionBody(72));
    yield* write("control.ts", functionBody(18));
    const seed = yield* commit();
    const from = yield* effectiveRequirement(
      (yield* openProject({ root, base: null }, standards)).head.policy,
      "api#size",
    );
    const rule = "universal@1#function-ceiling";
    const ceiling_ratchet = {
      id: "debt",
      owner: "team",
      authority: "api#size",
      from,
      seed,
      rules: [rule],
      reason: "Reduce debt",
    };
    yield* write(".contracts/decisions.yaml", JSON.stringify({ decisions: [], ceiling_ratchet }));
    yield* write("a.ts", functionBody(60));
    yield* commit();
    const store = new SummaryFiles(root);
    const query = Effect.fnUntraced(function* (fresh = false) {
      const project = yield* openProject({ root, base: null, fresh }, standards).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      return yield* plan(project);
    });
    const check = Effect.fnUntraced(function* (path: string, allowed: number) {
      const actual = yield* query();
      expect(actual).toEqual(yield* query(true));
      const id = actual.claims.find((c) => c.row === rule && c.cell === "head/head")?.subjects;
      const members = actual.sets.find((s) => s.id === id)?.members;
      expect(members?.find((m) => m.path === path)?.ratchet?.evidence.allowed).toBe(allowed);
    });
    renameSync(join(root, "a.ts"), join(root, "moved.ts"));
    yield* check("moved.ts", 60);
    yield* write("copy.ts", functionBody(60));
    yield* check("moved.ts", 50);
    rmSync(join(root, "copy.ts"));
    yield* check("moved.ts", 60);
    renameSync(join(root, "moved.ts"), join(root, "a.ts"));
    yield* write("a.ts", functionBody(61));
    yield* check("a.ts", 60);
  },
);

scenario(
  "only changed ceiling inputs require measurement and damaged summaries are rebuilt",
  function* ({ root, write }) {
    yield* write("a.ts", functionBody(65));
    yield* write("b.ts", functionBody(54));
    yield* write("bad.ts", "export const =");
    const store = new SummaryFiles(root);
    const measured: string[] = [];
    const query = Effect.fnUntraced(function* (fresh = false) {
      const { head } = yield* openProject({ root, base: null, fresh }, []).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      const sizeFacts = (path: string) => {
        if (!fresh) measured.push(path);
        return head.graph.sizeFacts(path);
      };
      return yield* measure({ ...head, graph: { ...head.graph, sizeFacts } }, head.policy);
    });
    const first = yield* query();
    expect(first.gaps.has("bad.ts")).toBeTrue();
    measured.length = 0;
    expect(yield* query()).toEqual(first);
    expect(measured).toEqual([]);
    yield* write("b.ts", functionBody(57));
    expect(yield* query()).toEqual(yield* query(true));
    expect(measured).toEqual(["b.ts"]);
    yield* write(".gitattributes", "a.ts linguist-generated");
    const changed = yield* query();
    expect(changed.files.has("a.ts")).toBeFalse();
    expect(changed).toEqual(yield* query(true));
    for (const identity of store.writes) truncateSync(store.file(identity), 1);
    measured.length = 0;
    expect(yield* query()).toEqual(changed);
    expect(measured.sort()).toEqual(["b.ts", "bad.ts"]);
  },
);

scenario("refreshing a crowded bucket keeps every current ceiling", function* ({ root, write }) {
  const store = new SummaryFiles(root);
  const query = Effect.fnUntraced(function* () {
    const { head } = yield* openProject({ root, base: null }, []).pipe(
      Effect.provideService(DerivedSummaryStore, store),
    );
    return yield* measure(head, head.policy);
  });
  let count = 0;
  for (let i = 0; count < 260; i++) {
    const path = `api-${i}.ts`;
    if (Bun.hash(path) % 32n !== 0n) continue;
    yield* write(path, "export const value = 1");
    count++;
  }
  const original = yield* query();
  expect(original.files.size).toBe(count);
  const first = [...original.files.keys()][0]!;
  yield* write(first, "export const value = 2");
  const edited = yield* query();
  expect(edited.gaps.size).toBe(0);
  expect(edited.files.size).toBe(count);
  expect(edited.files.get(first)).not.toEqual(original.files.get(first));
});
