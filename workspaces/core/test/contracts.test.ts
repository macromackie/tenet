import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import { standards, analyzers } from "../src/packs/index.ts";
import { overlay } from "../src/snapshot/index.ts";
import { Effect, type Scope } from "effect";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const repo = resolve(import.meta.dir, "../../..");
const root = resolve(repo, ".contracts/product");
const config = 'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"';
const policy = ".contracts/team/CONTRACT.md";
const child = "pkg/.contracts/api/CONTRACT.md";
type Files = Record<string, string | null>;

function contract(extra = "", body = "## Verify {#verify}", id = "team") {
  const header = `id: ${id}\nkind: boundary\nowner: developer\ngoverns: ["src/**"]`;
  return `---\n${header}\n${extra}\n---\n${body}`;
}

function edits(files: Files) {
  return Object.entries(files).map(([path, text]) => ({ path, text }));
}

function open(files: Files, packs: readonly C.Standard[] = standards) {
  return C.openProject({ root, base: null, cache: null, overlay: edits(files) }, packs);
}

const compare = Effect.fnUntraced(function* (before: Files, delta: Files) {
  const base = (yield* open(before)).head;
  const project = yield* open({ ...before, ...delta });
  const snapshot = base.snapshot;
  const revision = yield* overlay({ base: snapshot, head: snapshot, changes: [] }, edits(delta));
  expect(project.head.snapshot.id).toBe(revision.head.id);
  return { ...project, base, changes: revision.changes };
});

scenario("nested workspaces compile every module row and nested verification clause", function* () {
  const file = "workspaces/core/src/contracts/fixture.ts";
  const files: Files = { [file]: "" };
  const roots = ["", "workspaces/core/", "workspaces/evals/", "workspaces/web/"];
  for (const dir of roots) {
    const docs = new Bun.Glob(dir + ".contracts/*/CONTRACT.md");
    for (const path of docs.scanSync(repo)) {
      files[path] = readFileSync(resolve(repo, path), "utf8");
      const { root, example } = yield* C.parseContract(path, files[path]);
      if (example) files[root + "/" + example] = readFileSync(resolve(repo, root, example), "utf8");
    }
  }
  const project = yield* open(files, []);
  expect(project.root).toBe(root);
  expect(Object.keys(project.head.policy.topology?.edges ?? {})).toHaveLength(12);
  expect(project.head.policy.topology?.edges.review).toEqual(["contracts", "evidence"]);
  expect(project.head.policy.contracts.length).toBeGreaterThanOrEqual(10);
  for (const scope of ["all", "changed"] as const) {
    const { items, omitted } = yield* C.compile(project, scope, "mechanical");
    expect(
      omitted?.some((o) => o.clause === "core.queries#parity" && o.subjects.includes(file)),
    ).toBe(true);
    expect(new Set(items.map((o) => o.id)).size).toBe(items.length);
  }
});

scenario("frontmatter rejects duplicate keys at every depth, including flow maps", function* () {
  for (const extra of [
    "owner: other",
    "checks:\n  verify: bun\n  verify: test",
    'checks: {verify: {command: [bun], "command": [test]}}',
    "checks:\n  verify:\n    command: [bun]\n    command: [test]",
    "checks: {verify: [bun], verify: [test]}",
    "checks: {verify: one 'q, verify: [bun, 'q']}",
  ])
    expect((yield* Effect.flip(C.parseContract(policy, contract(extra)))).message).toMatch(
      /duplicate/i,
    );
  const duplicate = contract().replace("developer", "Team's docs\nowner: Team's code");
  expect((yield* Effect.flip(C.parseContract(policy, duplicate))).message).toMatch(/duplicate/i);
});

scenario("invalid schema, clause identities and command bindings fail closed", function* () {
  for (const source of [
    "no frontmatter",
    contract("typo: key"),
    contract().replace("boundary", "invalid"),
    contract().replace('["src/**"]', "[]"),
    contract().replace("src/**", "../x"),
    contract("example: ''"),
    contract("checks: {missing: [bun]}"),
    contract("checks: {verify: []}"),
    contract("checks: {verify: {command: ['']}}"),
    contract("checks: {verify: {typo: [bun]}}"),
    contract("", "## No anchor"),
    contract("", "## Bad {#X}"),
    contract() + "\n## Again {#verify}",
  ])
    expect(yield* Effect.flip(C.parseContract(policy, source))).toBeInstanceOf(
      C.ContractParseError,
    );
});

scenario("commands normalize to argv and fenced examples cannot bind a clause", function* () {
  for (const check of [
    "'bun test \"a b\"'",
    '[bun, test, "a b"]',
    '{command: [bun, test, "a b"]}',
  ]) {
    const source = contract("checks:\n  verify: " + check) + "\n~~~\n## Example\n~~~";
    const parsed = yield* C.parseContract(policy, source);
    expect(parsed.clauses[0]?.command).toEqual(["bun", "test", "a b"]);
  }
});

scenario(
  "nested discovery keeps projection, governed paths and declared checks independent",
  function* () {
    const body =
      "## Verify {#verify}\nImplements [A](../../../.contracts/team/CONTRACT.md#verify), [B](../../../.contracts/team/CONTRACT.md#two). See [docs](README.md).";
    const source = contract("example: src/a.ts\nchecks: {verify: [bun, test]}", body, "api");
    const project = yield* open({
      [policy]: contract() + "\n## Second {#two}",
      [child]: source,
      "pkg/src/a.ts": "",
      "src/a.ts": "",
      "pkg/src2/a.ts": "",
    });
    const { config, contracts, topology } = project.head.policy;
    expect(config).toBeNull();
    expect(topology).toBeNull();
    expect(contracts.find((c) => c.id === "api")?.clauses[0]?.parents).toEqual([
      "team#verify",
      "team#two",
    ]);
    const { items } = yield* C.compile(project, ["./pkg/src/"], "full");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      clause: "api#verify",
      subject: "pkg/src/a.ts",
      binding: { kind: "declared", command: ["bun", "test"] },
    });
    for (const path of ["pkg/missing", "../pkg"]) {
      const error = yield* Effect.flip(C.compile(project, [path], "full"));
      expect(error).toBeInstanceOf(C.ContractValidationError);
    }
  },
);

scenario(
  "integrity checks reject broken references, duplicate identities and invalid examples",
  function* () {
    expect((yield* Effect.flip(open({ "tenet.toml": "bad" }))).message).toMatch(/tenet.toml/);
    expect(
      (yield* Effect.flip(open({ [policy]: contract(), [child]: contract() }))).message,
    ).toMatch(/duplicate/i);
    for (const link of ["missing/CONTRACT.md#verify", "CONTRACT.md#absent", "CONTRACT.md#verify"]) {
      expect(
        (yield* Effect.flip(open({ [policy]: contract() + "\nImplements [self](" + link + ")." })))
          .message,
      ).toMatch(/unresolved|cycle/i);
    }
    for (const path of ["src/missing.ts", "outside.ts", "../invalid.ts"]) {
      expect(
        (yield* Effect.flip(open({ [child]: contract("example: " + path), "pkg/outside.ts": "" })))
          .message,
      ).toMatch(/example/);
    }
  },
);

scenario("module tables reject missing dependencies and cycles", function* () {
  const table =
    "## Modules {#module-dag}\n| Module | Allowed direct dependencies |\n| --- | --- |\n| a | b |";
  for (const suffix of ["", "\n| b | a |"]) {
    expect((yield* Effect.flip(open({ [policy]: contract("", table + suffix) }))).message).toMatch(
      /unknown|cycle/i,
    );
  }
});

scenario(
  "hypothetical views belong to the project and leave the captured tree intact",
  function* () {
    const project = yield* open({ "src/real.ts": "" });
    const path = "src/virtual.ts";
    expect((yield* C.placement(project, "src/real.ts")).view).toBe(project.head);
    expect(yield* Effect.flip(C.placement(project, "../escape"))).toBeInstanceOf(
      C.ContractValidationError,
    );
    const { view, hypothetical } = yield* C.placement(project, "./" + path);
    expect(hypothetical).toBe(true);
    expect((yield* view.runtime.run(view.snapshot.exists, path)).value).toBe(true);
    expect((yield* project.head.runtime.run(project.head.snapshot.exists, path)).value).toBe(false);
    expect(yield* Effect.promise(() => Bun.file(resolve(root, path)).exists())).toBe(false);
    yield* project.close();
    expect((yield* Effect.flip(view.runtime.run(view.snapshot.exists, path))).message).toMatch(
      /closed/,
    );
  },
);

scenario("changed coverage keeps rename endpoints, deletions and transitive callers", function* () {
  const project = yield* compare(
    {
      [policy]: contract(),
      "src/old.ts": "export const x = 1",
      "src/delete.ts": "gone",
      "src/use.ts": "import './old'",
      "src/caller.ts": "import './use'",
      "src/other.ts": "",
    },
    { "src/old.ts": null, "src/new.ts": "export const x = 1", "src/delete.ts": null },
  );
  expect(project.changes.some((c) => c.kind === "rename")).toBe(true);
  const { items } = yield* C.compile(project, "changed", "full");
  const paths = (cell: C.Cell) => items.filter((o) => o.cell === cell).map((o) => o.subject);
  expect(paths("base/base")).toEqual(["src/delete.ts", "src/old.ts"]);
  // The unresolved import in use.ts makes any source a potential caller.
  expect(paths("head/head")).toEqual(["src/caller.ts", "src/new.ts", "src/other.ts", "src/use.ts"]);
});

scenario(
  "policy comparisons preserve old authority when a requirement changes or disappears",
  function* () {
    const before = { [policy]: contract() + "\n## Removed {#removed}", "src/a.ts": "" };
    const project = yield* compare(before, { [policy]: contract() + "\nNew wording." });
    const { items, policyChanges = [] } = yield* C.compile(project, "changed", "full");
    const change = policyChanges.find((c) => c.clause === "team#verify");
    const item = items.find((o) => o.subject === "team#verify" && o.scope === "policy");
    if (!item || !change) return yield* Effect.fail("Missing authority comparison");
    const { head, base } = project;
    const get: C.Analysis["read"]["get"] = (q, input) =>
      Effect.map(head.runtime.run(q, input), (t) => t.value);
    const ctx = { ...head, read: { get }, basePolicy: base.policy, policyChanges };
    const { gap, failures } = yield* analyzers.inspect(ctx, item);
    expect(failures).toEqual([]);
    expect(gap).toBe(C.authorityEscalationReason(change.clause));
    expect(C.needsSemanticWordingEscalation(change, gap ?? "")).toBe(true);
    const cells = (clause: string) => items.filter((o) => o.clause === clause).map((o) => o.cell);
    expect(cells("team#verify")).toEqual(["base/base", "base/head", "head/base", "head/head"]);
    expect(cells("team#removed")).toEqual(["base/base", "base/head"]);
    const original = yield* compare(before, {});
    const old = (yield* C.compile(original, "all", "full")).items.find(
      (o) => o.clause === "team#verify",
    );
    const current = items.find((o) => o.cell === "head/head" && o.clause === "team#verify");
    expect(current?.id).toBe(old?.id);
    expect(current?.requirement).not.toBe(old?.requirement);
    expect((yield* C.compile(original, "changed", "full")).emptyReason).toBeTruthy();
  },
);

scenario("a checker edit selects its governed files and invalidates prior evidence", function* () {
  const before = {
    [child]: contract("checks: {verify: {command: [bun, ./checks/test.ts]}}"),
    "pkg/src/a.ts": "",
    "pkg/checks/test.ts": "import './helper'",
    "pkg/checks/helper.ts": "export * from './nested.ts'",
    "pkg/checks/nested.ts": "pass()",
  };
  const p = yield* compare(before, { "pkg/checks/nested.ts": "fail()" });
  const { items } = yield* C.compile(p, "changed", "mechanical");
  const current = items.find((o) => o.cell === "head/head");
  expect(current).toMatchObject({ clause: "team#verify", subject: "pkg/src/a.ts" });
  const prior = yield* C.compile(yield* compare(before, {}), "all", "mechanical");
  expect(current?.requirement).not.toBe(prior.items[0]?.requirement);
});

scenario("a split cycle and deleted functions stay on the base snapshot", function* () {
  const project = yield* compare(
    {
      "tenet.toml": config,
      "a.ts": "import './b';function f(){}",
      "b.ts": "import './a'",
    },
    { "a.ts": null, "b.ts": "" },
  );
  const { items } = yield* C.compile(project, "changed", "mechanical");
  for (const scope of ["symbol", "component"])
    expect(items.filter((o) => o.scope === scope).map((o) => o.cell)).toEqual(["base/base"]);
});

scenario("coverage compares additions, future paths and paired moves", function* () {
  const file = "src/a.ts";
  const before = { [policy]: contract(), [file]: "export const a = 1" };
  const narrow = contract().replace("src/**", file);
  const added = yield* compare(before, { [policy]: narrow, "src/b.ts": "" });
  expect((yield* C.authorityPlan(added)).changes[0]?.lostSubjects).toEqual(["src/b.ts"]);
  const empty = yield* compare({ [policy]: contract() }, { [policy]: narrow });
  expect((yield* C.authorityPlan(empty)).changes[0]?.kind).toBe("narrowed");
  const moved = yield* compare(before, {
    [policy]: contract().replace("src/**", "lib/**"),
    [file]: null,
    "lib/a.ts": before[file],
  });
  expect((yield* C.authorityPlan(moved)).changes[0]?.lostSubjects).toEqual([]);
});
