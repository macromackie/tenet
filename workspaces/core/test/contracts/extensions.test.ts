import { fixture, effectTest, write } from "../fixture.ts";
import { ContractConfigError, ContractValidationError } from "../../src/contracts/policy/errors.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { config, fake, memory, open, target } from "../tools/probe.ts";

const packs = standards;

function subjects(plan: C.ChecklistPlan, row: string) {
  const claim = plan.claims.find((c) => c.row === row && c.cell === "head/head");
  return plan.sets.find((set) => set.id === claim?.subjects)?.members ?? [];
}

effectTest("adoption rejects competing versions and requires the inherited standard", function* () {
  for (const family of ["universal", "typescript"]) {
    const text = config(family + "@1", family + "@2");
    expect(yield* Effect.flip(C.parseConfig(text))).toBeInstanceOf(ContractConfigError);
  }
  for (const previous of ["universal@1", "universal@2", "universal@3"]) {
    const duplicate = config(previous, "universal@3");
    expect(yield* Effect.flip(C.parseConfig(duplicate))).toBeInstanceOf(ContractConfigError);
  }
  const root = yield* fixture({ "tenet.toml": config("universal@1", "typescript@2") });
  expect(
    yield* Effect.flip(
      C.openPreview(
        root,
        packs.filter((p) => p.id !== "typescript@1"),
      ),
    ),
  ).toBeInstanceOf(ContractValidationError);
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

effectTest(
  "coverage includes unnominated production scopes independently of validity",
  function* () {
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
  },
);

effectTest(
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

effectTest("planned paths do not inflate an empty production population", function* () {
  const root = yield* fixture({
    ".contracts/app/CONTRACT.md": doc.replace(/entries:.*\n/u, ""),
    "test/only.ts": "export {}",
  });
  const view = yield* C.openPreview(root, []);
  const guide = yield* C.placement(view, "src/handlers/new.ts", []);
  expect(guide.architecturalRole).toEqual({ role: "handler", basis: "path" });
  expect(guide.recommendations).toEqual([]);
  const { pressure } = yield* C.health(view);
  const empty = { files: 0, median: null, p95: null, max: null };
  expect(pressure.contractsPerFile).toEqual(empty);
  expect(pressure.wordsPerFile).toEqual(empty);
});

effectTest(
  "only effective TypeScript rules supply advice, even below the observation threshold",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("typescript@2"),
      "src/Old.ts": "export const run = (id, dryRun: boolean) => send(id, dryRun)",
    });
    const catalog = packs.map((pack) => ({
      ...pack,
      rules: pack.rules.filter((rule) => rule.clause !== "typescript@2#named-arguments"),
    }));
    const view = yield* C.openPreview(root, catalog);
    const guide = yield* C.placement(view, "src/new.ts", []);
    expect(guide.conventions).toEqual([]);
    expect(guide.recommendations.map((r) => [r.topic, r.conflicting])).toEqual([
      ["options", 1],
      ["function", 1],
      ["filename", 1],
    ]);
    expect((yield* C.placement(view, "src/new.py", [])).recommendations).toEqual([]);
  },
);

effectTest(
  "export evidence outranks path hints and a structural fallback stays labeled",
  function* () {
    const root = yield* fixture({
      "src/store.tsx": "export function Button() { return <button/> }",
      "src/configuration.ts": "export const defaults = {limit:1}",
      ".contracts/app/CONTRACT.md": doc.replace(/entries:.*\n/u, "example: src/configuration.ts\n"),
    });
    const view = yield* C.openPreview(root, []);
    const path = "src/configuration.ts";
    const guide = yield* C.placement(view, "src/store.tsx", [
      { contract: "app", path, claim: C.exampleClaimId("head/head", "app", path) },
    ]);
    expect(guide.architecturalRole).toEqual({ role: "component", basis: "export" });
    expect(guide.example).toBe("src/configuration.ts");
    expect(guide.exampleMatch).toBe("structural");
    expect(guide.exampleRole).toEqual({ role: null, basis: "unknown" });
  },
);

effectTest("adopted suffixes govern placement, sibling advice and filename evidence", function* () {
  const initial = config("typescript@2");
  const root = yield* fixture({
    "tenet.toml": initial,
    "src/a.types.ts": "export type A = string",
    "src/b.types.ts": "export type B = string",
    "src/c.types.ts": "export type C = string",
  });
  const { store } = memory();
  const sandbox = fake(() => Effect.die("Unexpected native execution"));
  const filename = "typescript@2#filename-grammar";
  const inspect = Effect.fnUntraced(function* (fresh = false) {
    const project = yield* C.openProject({ root, base: null }, packs);
    const guide = yield* C.placement(project.head, "src/next.types.ts", []);
    const plan = yield* C.plan(project, "all");
    const probes = yield* open({ project, plan }, sandbox, store, fresh);
    const { hit, receipt } = yield* probes.await(target(probes, filename));
    const requirement = (row: string) =>
      plan.claims.find((c) => c.row === row && c.cell === "head/head")?.requirement;
    return {
      conforms: guide.nameConforms,
      style: guide.conventions.find((c) => c.topic === "filename")?.dominant,
      conflicts: guide.recommendations.find((c) => c.topic === "filename")?.conflicting,
      hit,
      verdict: receipt.result,
      rule: requirement(filename),
      control: requirement("typescript@2#function-form"),
      policy: project.head.policy.digest,
    };
  });
  const before = yield* inspect();
  expect(before).toMatchObject({ conforms: false, conflicts: 3 });
  write(root, "tenet.toml", initial + 'filenameRoles=["types"]');
  const after = yield* inspect();
  expect(after).toMatchObject({ conforms: true, style: "kebab-case", conflicts: 0 });
  expect(after.policy).not.toBe(before.policy);
  expect(after.rule).not.toBe(before.rule);
  expect(after.control).toBeDefined();
  expect(after.control).toBe(before.control);
  expect(after.verdict).toBe("pass");
  expect((yield* inspect()).hit).toBeTrue();
  write(root, "tenet.toml", initial + 'filenameRoles=["errors"]');
  const changed = yield* inspect();
  expect(changed).toMatchObject({ hit: false, verdict: "fail" });
  expect(changed).toEqual(yield* inspect(true));
});
