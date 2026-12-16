import { expect } from "bun:test";
import { Effect } from "effect";
import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { config, fixture, scenario, write } from "../tools/probe.ts";

const packs = standards;

function subjects(plan: C.ChecklistPlan, row: string) {
  const claim = plan.claims.find((c) => c.row === row && c.cell === "head/head");
  return plan.sets.find((set) => set.id === claim?.subjects)?.members ?? [];
}

scenario("adoption rejects competing versions and requires the inherited standard", function* () {
  for (const family of ["universal", "typescript"]) {
    const text = config(family + "@1", family + "@2");
    expect(yield* Effect.flip(C.parseConfig(text))).toBeInstanceOf(C.ContractConfigError);
  }
  const root = yield* fixture({ "tenet.toml": config("universal@1", "typescript@2") });
  expect(
    yield* Effect.flip(
      C.openPreview(
        root,
        packs.filter((p) => p.id !== "typescript@1"),
      ),
    ),
  ).toBeInstanceOf(C.ContractValidationError);
  const view = yield* C.openPreview(root, packs);
  expect(view.policy.packs.map((p) => p.id)).toEqual([
    "typescript@1",
    "typescript@2",
    "universal@1",
  ]);
});

const doc = [
  "---",
  "id: app",
  "owner: team",
  "kind: machine",
  'governs: ["**/*"]',
  "entries: {capabilities: [src/mail, src/tiny]}",
  "---",
  "## Rules",
  "Enforced by `mise run lint`.",
  "## Verify {#verify}",
  "Verify coverage.",
].join("\n");

scenario("coverage includes unnominated production scopes independently of validity", function* () {
  const root = yield* fixture({
    "tenet.toml": config("universal@2", "typescript@2"),
    ".contracts/global/CONTRACT.md": doc
      .replace("id: app", "id: umbrella")
      .replace(/entries:.*\n/u, "")
      .replace("Enforced by", "Previously enforced by"),
    "app/package.json": '{"name":"app"}',
    "app/.contracts/local/CONTRACT.md": doc,
    "app/src/tiny/a.ts": "export const a=1",
    "app/src/tiny/b.ts": "export const b=1",
  });
  for (const name of ["a", "b", "c"]) {
    write(root, "app/src/mail/" + name + ".ts", "export const n=1");
    write(root, "app/src/tiny/" + name + ".spec.ts", "export const n=1");
    write(root, "app/src/tiny/" + name + ".gen.ts", "export const n=1");
    write(root, "app/docs/" + name + ".md", "Documentation");
  }
  const plan = yield* C.plan(yield* C.openProject({ root, base: null }, packs), "all");
  expect(subjects(plan, "universal@1#canonical-examples")).toHaveLength(0);
  const coverage = subjects(plan, "universal@2#canonical-example-coverage");
  expect(coverage.map((m) => m.target)).toEqual(["app/src/mail"]);
  expect(subjects(plan, "universal@2#verifiable-enforcement").map((m) => m.id)).toEqual(["app"]);
  expect(subjects(plan, "typescript@2#filename-grammar")).toHaveLength(5);
});

scenario(
  "package hazards require invocation provenance and local targets remain distinct",
  function* () {
    const root = yield* fixture({
      "package.json": '{"name":"app","dependencies":{"driver":"1"}}',
      "a.ts":
        'import {run as invoke} from "driver"; import {run} from "./b"; invoke(); run(); eval("1");',
      "b.ts": "export function run() {}",
    });
    const view = yield* C.openPreview(root, []);
    const file = (yield* view.graph.operations("a.ts")).value;
    if (!file) return yield* Effect.die("Missing invocation facts");
    const matched = (rule: string) =>
      file.operations
        .filter((operation) => C.matchesHazard({ rule, operation, file }))
        .map((op) => op.target);
    expect(matched("./b.ts#run")).toEqual(["b.ts#run"]);
    expect(matched("eval")).toEqual(["eval"]);
    expect(matched("driver#run")).toEqual(["driver.run"]);
    const operation = file.operations.find((op) => op.target === "driver.run");
    if (!operation) return yield* Effect.die("Missing driver call");
    const local = { ...file, calls: file.calls.filter((c) => c.column !== operation.column) };
    expect(
      C.hazardousOperation({ hazards: [{ rule: "driver#run" }], operation, file: local }),
    ).toBe(false);
    expect(
      C.hazardousOperation({ hazards: [{ rule: "driver.run" }], operation, file: local }),
    ).toBe(true);
  },
);
