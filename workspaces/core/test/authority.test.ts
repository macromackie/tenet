import { expect, test } from "bun:test";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import { Effect, Schema, type Scope } from "effect";
import { fingerprint, makeJsonlTracerLayer } from "../src/kernel/index.ts";
import { overlay } from "../src/snapshot/index.ts";

const root = resolve(import.meta.dir, "../../../.contracts/product");
const config = 'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"';
const canonical = "universal@1#canonical-examples";
const standard: C.Standard = {
  id: "universal@1",
  digest: fingerprint("preview"),
  rules: [
    { clause: canonical, domain: "contract", scope: "contract", text: "example", tool: null },
    { clause: "universal@1#check", domain: "repository", scope: "repo", text: "ok", tool: null },
  ],
};
const authority = "universal@1#policy-authority";
const engineering = ".contracts/engineering/CONTRACT.md";
const product = ".contracts/product/CONTRACT.md";
const local = "pkg/.contracts/review/CONTRACT.md";
const decisions = "pkg/.contracts/decisions.yaml";
const clause = "core.review#cleanup";
const file = "pkg/src/runner.ts";
type Files = Record<string, string | null>;

function contract(id = "core.review", extra = "", body = "## Stop {#cleanup}", scope = "src/**") {
  const owner = id.split(".")[0];
  const header = `id: ${id}\nowner: ${owner}\nkind: function\ngoverns: ["${scope}"]`;
  return `---\n${header}\n${extra}\n---\n${body}`;
}

const implementsStop = "Implements [Stop](../../../.contracts/product/CONTRACT.md#stop).";
const layers = {
  [engineering]: contract("engineering", "", "## Preserve {#intent}", "rules/**"),
  [product]: contract(
    "product",
    "",
    "## Stop {#stop}\nImplements [Intent](../engineering/CONTRACT.md#intent).",
    "api/**",
  ),
  [local]: contract() + "\n" + implementsStop,
  "rules/a.ts": "",
  "api/a.ts": "",
  [file]: "export function run() {}",
};

function edits(files: Files) {
  return Object.entries(files).map(([path, text]) => ({ path, text }));
}

function open(files: Files) {
  return C.openProject({ root, base: null, cache: null, overlay: edits(files) }, [standard]);
}

const transition = Effect.fnUntraced(function* (before: Files, delta: Files) {
  const base = (yield* open(before)).head;
  const project = yield* open({ ...before, ...delta });
  const snapshot = base.snapshot;
  const { changes } = yield* overlay({ base: snapshot, head: snapshot, changes: [] }, edits(delta));
  return { ...project, base, changes };
});

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}
function checkAuthority(inventory: C.Inventory, subject: string) {
  const checks = inventory.items.filter((o) => o.subject === subject && o.clause === authority);
  const binding = { kind: "embedded", rule: authority };
  expect(checks).toMatchObject([{ cell: "head/head", binding, scope: "policy" }]);
}

scenario("a parent edit reaches all four cells, descendants and callers", function* () {
  const caller = "consumer.ts";
  const use = contract("use", "", "## Use {#use}", caller);
  const before = {
    ...layers,
    [caller]: "import './pkg/src/runner'",
    ".contracts/use/CONTRACT.md": use,
  };
  const project = yield* transition(before, { [engineering]: layers[engineering] + "\nRevised." });
  const inventory = yield* C.compile(project, [engineering], "full");
  for (const [id, subject] of [
    ["engineering#intent", "rules/a.ts"],
    ["product#stop", "api/a.ts"],
    [clause, file],
  ]) {
    const items = inventory.items.filter((o) => o.clause === id && o.subject === subject);
    expect(items.map((o) => o.cell)).toEqual(["base/base", "base/head", "head/base", "head/head"]);
    expect(items.map((o) => o.side)).toEqual(["base", "comparison", "comparison", "head"]);
  }
  expect(inventory.items.some((o) => o.subject === caller)).toBe(true);
  expect(inventory.policyChanges?.[0]?.affectedOwners).toEqual(["core", "engineering", "product"]);
});

scenario("deleted and narrowed clauses retain prior coverage", function* () {
  const changes = [
    { kind: "deleted", delta: { [local]: null, [file]: null } },
    { kind: "deleted", delta: { [local]: contract("core.review", "", "## New {#other}") } },
    { kind: "narrowed", delta: { [local]: layers[local].replace("src/**", "other/**") } },
  ];
  for (const { kind, delta } of changes) {
    const project = yield* transition(layers, delta);
    const inventory = yield* C.compile(project, "changed", "mechanical");
    checkAuthority(inventory, clause);
    expect(inventory.policyChanges?.find((c) => c.clause === clause)).toMatchObject({
      kind,
      lostSubjects: [file],
      baseOwner: "core",
    });
    const old = inventory.omitted?.filter((o) => o.clause === clause && o.subjects.includes(file));
    expect(old?.map((o) => o.cell)).toEqual(["base/base", "base/head"]);
  }
});

scenario("deletion remains reviewable without governed files", function* () {
  const project = yield* transition({ [local]: contract() }, { [local]: null });
  const inventory = yield* C.compile(project, [local], "full");
  checkAuthority(inventory, clause);
  const items = inventory.items.filter((o) => o.clause === clause);
  expect(items.map((o) => o.cell)).toEqual(["base/base", "base/head"]);
});

scenario("removing the universal pack cannot disable its own authority check", function* () {
  const project = yield* transition({ "tenet.toml": config }, { "tenet.toml": null });
  const inventory = yield* C.compile(project, "changed", "mechanical");
  checkAuthority(inventory, "universal@1");
  expect(inventory.policyChanges?.[0]?.kind).toBe("deleted");
  expect(
    inventory.items.some((o) => o.clause === "universal@1#check" && o.cell === "base/head"),
  ).toBe(true);
});

function decision(from: string, owner = "core", successor: string[] = []) {
  const fields = { id: "retire", owner, replaces: [clause], successor, reason: "Retired", from };
  return JSON.stringify({ decisions: [fields] });
}

scenario("a decision binds the base owner, inherited intent and exact disposition", function* () {
  const original = (yield* open(layers)).head.policy;
  const digest = yield* C.effectiveRequirement(original, clause);
  const changed = (yield* open({ ...layers, [engineering]: layers[engineering] + "\nStronger." }))
    .head.policy;
  const stale = yield* C.effectiveRequirement(changed, clause);
  const cases: [string, boolean, string?][] = [
    [decision(digest), false, "other/.contracts/decisions.yaml"],
    [decision(digest), true],
    [decision(digest, "impostor"), false],
    [decision(stale), false],
    [decision(digest, "core", ["absent#stop"]), false],
  ];
  const next = contract("core.review", "", "## New {#stop}").replace(
    "owner: core",
    "owner: impostor",
  );
  for (const [source, accepted, path = decisions] of cases) {
    const project = yield* transition(layers, {
      [local]: next,
      [path]: source,
    });
    const inventory = yield* C.compile(project, "changed", "full");
    expect(inventory.policyChanges?.[0]?.decision?.id ?? null).toBe(accepted ? "retire" : null);
  }
});

scenario("an approved successor can supply lineage across owners", function* () {
  const digest = yield* C.effectiveRequirement((yield* open(layers)).head.policy, clause);
  const project = yield* transition(layers, {
    [local]: contract("new.review"),
    [decisions]: decision(digest, "core", ["new.review#cleanup"]),
  });
  const { policyChanges } = yield* C.compile(project, "changed", "full");
  expect(policyChanges?.[0]).toMatchObject({
    kind: "replaced",
    affectedOwners: ["core", "new"],
    successors: ["new.review#cleanup"],
  });
});

scenario("decisions reject duplicate, unknown and malformed fields", function* () {
  const valid = decision(fingerprint("prior"));
  const path = ".contracts/decisions.yaml";
  for (const source of [
    valid.replace('"owner"', '"owner":"core","owner"'),
    valid.replace('"owner"', '"typo":true,"owner"'),
    decision("b3:bad"),
    valid.replace(clause, "invalid"),
    valid.replace(`["${clause}"]`, "[]"),
    valid.replace("[]", "null"),
  ])
    expect(yield* Effect.flip(open({ [path]: source }))).toBeInstanceOf(C.ContractDecisionError);
  const duplicate = yield* Effect.flip(open({ [path]: valid, [decisions]: valid }));
  expect(duplicate.message).toMatch(/Duplicate/);
});

scenario("splits retain coverage and expose stale checks and projections", function* () {
  const checked = layers[local].replace("kind:", "checks: {cleanup: [bun, test]}\nkind:");
  const before = { ...layers, [local]: checked };
  const extra = `replaces: {first: ["${clause}"], second: ["${clause}"]}`;
  const body = "## A {#first}\n" + implementsStop + "\n## B {#second}";
  const next = contract("core.review", extra + "\nchecks: {first: [bun, test]}", body);
  const project = yield* transition(before, { [local]: next });
  const inventory = yield* C.compile(project, [local], "full");
  expect(inventory.policyChanges?.[0]).toMatchObject({
    kind: "split",
    successors: ["core.review#first", "core.review#second"],
    missingProjections: ["core.review#second"],
    obsoleteChecks: ["core.review#second"],
    lostSubjects: [],
  });
});

scenario("example nominations leave intent intact", function* () {
  const nominate = (path: string) => layers[local].replace("kind:", "example: " + path + "\nkind:");
  const before = { ...layers, "tenet.toml": config, "pkg/src/b.ts": layers[file] };
  const first = nominate("src/runner.ts");
  for (const [old, next, revisions] of [
    [layers[local], first, 1],
    [first, nominate("src/b.ts"), 2],
    [first, layers[local], 1],
  ] as const) {
    const project = yield* transition({ ...before, [local]: old }, { [local]: next });
    const inv = yield* C.compile(project, "changed", "full");
    expect(inv.policyChanges ?? []).toEqual([]);
    expect(yield* C.effectiveRequirement(project.head.policy, clause)).toBe(
      yield* C.effectiveRequirement(project.base.policy, clause),
    );
    expect(inv.items.some((o) => o.clause === clause && o.cell !== "head/head")).toBe(false);
    const examples = inv.items.filter((o) => o.clause === canonical && o.subject === "core.review");
    expect(new Set(examples.map((o) => o.requirement)).size).toBe(revisions);
    expect(examples.some((o) => o.cell === "head/head")).toBe(next.includes("example:"));
  }
  for (const next of [first + "\nStronger.", first.replace("src/**", "src/*.ts")]) {
    const project = yield* transition({ ...before, [local]: first }, { [local]: next });
    const inv = yield* C.compile(project, "changed", "full");
    expect(inv.policyChanges?.[0]?.clause).toBe(clause);
    expect(inv.items.filter((o) => o.clause === clause && o.subject === file)).toHaveLength(4);
  }
});

scenario("a merge binds each predecessor and expires on successor edits", function* () {
  const before = { [local]: contract() + "\n## Old {#old}" };
  const lineage = 'replaces: {new: ["core.review#cleanup","core.review#old"]}';
  const after = contract("core.review", lineage, "## New {#new}");
  const { base, head } = yield* transition(before, { [local]: after });
  const replaces = [clause, "core.review#old"];
  const from: Record<string, string> = {};
  for (const id of replaces) from[id] = yield* C.effectiveRequirement(base.policy, id);
  const successor = ["core.review#new"];
  const to = yield* C.effectiveRequirement(head.policy, "core.review#new");
  const approval = { id: "merge", owner: "core", reason: "combine", replaces, from, successor, to };
  for (const next of [after, after + "\nChanged."]) {
    const text = JSON.stringify({ decisions: [approval] });
    const project = yield* transition(before, { [local]: next, [decisions]: text });
    const record = project.head.policy.decisions?.[0];
    expect(record).toMatchObject({ file: decisions, root: "pkg", from });
    const { changes } = yield* C.authorityPlan(project);
    expect(changes.filter((c) => c.decision)).toHaveLength(next === after ? 2 : 0);
  }
});

scenario("fresh lineage must resolve while historical predecessors can stay retired", function* () {
  const prior = contract("core.review", 'replaces: {cleanup: ["nothere#typo"]}');
  const next = yield* transition(layers, { [local]: prior });
  expect((yield* Effect.flip(C.authorityPlan(next))).message).toMatch(/nothere#typo/);
  const history = yield* transition({ [local]: prior }, { [local]: prior + "\nReworded." });
  const { changes } = yield* C.authorityPlan(history);
  expect(changes).toHaveLength(1);
  for (const change of changes) {
    const reason = C.authorityEscalationReason(clause);
    expect(C.needsSemanticWordingEscalation(change, reason)).toBe(true);
    expect(C.needsSemanticWordingEscalation(change, "Missing evidence")).toBe(false);
  }
});

scenario("FFI is valid but cannot be checked mechanically", function* () {
  const files = 'path="unsafe/raw.ts", entry="safe.ts"';
  const why = 'owner="core", reason="native", removal="portable"';
  const text = `hazard = [{ id="foreign", rule="ffi", ${files}, ${why} }]\n${config}`;
  const { hazard } = yield* C.parseConfig(text);
  expect(hazard.map((h) => C.isHazardRuleMechanicallySupported(h.rule))).toEqual([false]);
  expect(C.isHazardRuleMechanicallySupported("fs-write")).toBe(true);
  expect(C.isHazardRuleMechanicallySupported("fs.writeFile")).toBe(true);
  const failure = yield* Effect.flip(C.parseConfig(text.replace("ffi", "typo")));
  expect(failure).toBeInstanceOf(C.ContractConfigError);
});

scenario("reshape traces compilation and emits one obligation per action", function* () {
  const spans = new Set<string>();
  const tracer = makeJsonlTracerLayer((span) => spans.add(span.name));
  const project = yield* open({});
  const inv = yield* C.compile(project, "all", "reshape").pipe(Effect.provide(tracer));
  expect(spans.has("tenet.contracts.compile")).toBe(true);
  expect(inv.items).toHaveLength(6);
  expect(inv.items.map((o) => o.clause)).toEqual(C.ReshapeAction.literals.map(C.reshapeClause));
  expect(Schema.is(C.ReshapeAction)("unknown")).toBe(false);
  const items = [{ ...inv.items[0], id: "invalid" }];
  expect(Schema.is(C.Inventory)({ ...inv, items })).toBe(false);
});
