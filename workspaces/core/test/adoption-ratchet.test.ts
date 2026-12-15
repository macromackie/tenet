import { afterEach, beforeEach, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "../src/contracts/index.ts";
import { seal } from "../src/evidence/index.ts";
import { execute, SandboxLive } from "../src/mechanical/index.ts";
import { analyzers, standards, planSync, syncNotes } from "../src/packs/index.ts";
import { captureSeed } from "../src/snapshot/index.ts";

const file = "universal@1#file-ceiling";
const fn = "universal@1#function-ceiling";
const authority = "engineering#size";
const decisions = ".contracts/decisions.yaml";
const path = ".contracts/engineering/CONTRACT.md";
const toml = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const contract =
  '---\nid: engineering\nowner: team\nkind: package\ngoverns: ["*.ts"]\n---\n## Size {#size}\nKeep code small.';
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-size-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}
function write(path: string, source: string) {
  writeFileSync(join(root, path), source);
}
function git(...args: string[]) {
  const r = Bun.spawnSync(
    ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
    { cwd: root },
  );
  expect(r.exitCode, r.stderr.toString()).toBe(0);
  return r.stdout.toString().trim();
}
function commit() {
  git("add", ".");
  git("commit", "--no-gpg-sign", "-qm", "policy");
  return git("rev-parse", "HEAD");
}
function body(lines: number, name = "work") {
  return "export function " + name + "() {\n" + "  // debt\n".repeat(lines - 2) + "}\n";
}
function open(headOnly = false) {
  return C.openProject({ root, base: null, cache: null, headOnly, overlay: [] }, standards);
}
const adopt = Effect.fnUntraced(function* (source = body(120), prefix = "") {
  git("init", "-q");
  mkdirSync(join(root, prefix, ".contracts/engineering"), { recursive: true });
  write("tenet.toml", toml);
  write(prefix + path, contract);
  write(prefix + "a.ts", source);
  if (prefix) write("a.ts", source);
  const seed = commit();
  const prior = yield* open();
  const from = yield* C.effectiveRequirement(prior.head.policy, authority);
  const record = [
    "decisions: []",
    "ceiling_ratchet:",
    "  id: adoption",
    "  owner: team",
    "  authority: " + authority,
    "  from: " + from,
    "  seed: " + seed,
    "  rules:",
    "    - " + file,
    "    - " + fn,
    "  reason: Reduce existing debt.",
  ].join("\n");
  mkdirSync(join(root, ".contracts"), { recursive: true });
  write(decisions, record);
  return { seed, from, record };
});
const review = Effect.fnUntraced(function* (project: C.Project) {
  const inventory = yield* C.compile(project, "all", "mechanical");
  const limits = { ms: 1000, bytes: 1024, memory: 1e8, processes: 4, scratch: 1024 };
  const result = yield* execute({
    project,
    inventory,
    analyzers,
    limits,
    emit: () => Effect.void,
  }).pipe(Effect.provide(SandboxLive));
  return yield* seal("R1", inventory, result.results, { total_ms: 1 }, result.end, 0, {
    base: project.base.policy,
    head: project.head.policy,
  });
});
const allowance = Effect.fnUntraced(function* (headOnly = false) {
  const project = yield* open(headOnly);
  const inv = yield* C.compile(project, "all", "mechanical");
  return inv.items
    .filter((o) => o.cell === "head/head" && o.clause === fn && o.scope === "symbol")
    .map((o) => o.ratchet?.evidence.allowed);
});

test("the smaller historical measurement binds, with strict limits for new subjects", () => {
  for (const [seed, base, actual, allowed, outcome] of [
    [120, 120, 120, 120, "debt"],
    [120, 120, 95, 120, "debt"],
    [120, 95, 96, 95, "violated"],
    [120, 49, 51, 50, "violated"],
    [null, null, 51, 50, "violated"],
    [120, 120, 121, 120, "violated"],
    [null, 95, 51, 50, "violated"],
    [120, null, 49, 50, "holds"],
    [undefined, 95, 55, 50, "unverified"],
    [120, undefined, 55, 50, "unverified"],
  ] as const) {
    const context = C.calculateRatchet({
      nominal: 50,
      seed,
      base,
      actual,
      authority,
      role: "production",
      role_reason: "source",
    });
    expect(context).toMatchObject({ outcome, evidence: { allowed } });
  }
});

scenario(
  "adoption preserves strict comparison proofs and shrinkage survives loss of private state",
  function* () {
    const { seed, from } = yield* adopt();
    const project = yield* open();
    const plan = yield* planSync(project.head);
    expect(syncNotes(plan).join("\n")).toContain(seed);
    expect(plan.adoption).toBeUndefined();
    expect(plan.active_ratchet).toMatchObject({
      authority,
      from,
      covered: 1,
      seed,
      count: 1,
      excess_lines: 70,
      owner: "team",
    });
    const first = yield* review(project);
    const prior = first.manifest.inventory.items.find(
      (o) => o.clause === fn && o.cell === "base/head",
    );
    expect(first.manifest.comparisons).toContainEqual(
      expect.objectContaining({ id: prior?.id, outcome: "violated" }),
    );
    expect(first.report.findings).toEqual([]);
    expect(
      first.report.obligations.find((o) => o.clause === fn && o.id !== prior?.id)?.outcome,
    ).toBe("holds");
    write("a.ts", body(95));
    commit();
    write("a.ts", "// shifted\n" + body(96));
    mkdirSync(join(root, ".tenet"), { recursive: true });
    write(".tenet/cache", "irrelevant");
    expect(yield* allowance()).toEqual([95]);
    rmSync(join(root, ".tenet"), { recursive: true });
    const cold = yield* review(yield* open());
    expect(cold.report.findings).toContainEqual(expect.objectContaining({ clause: fn }));
    write("a.ts", body(49));
    commit();
    write("a.ts", body(51));
    expect(yield* allowance()).toEqual([50]);
  },
);

scenario("only one-to-one bindings survive renames, copies and splits", function* () {
  yield* adopt();
  commit();
  write("a.ts", "// shifted\n" + body(120, "renamed"));
  expect(yield* allowance()).toEqual([120]);
  write("a.ts", body(120) + body(120, "copy"));
  expect(yield* allowance()).toEqual([50, 120]);
  write("a.ts", body(60, "part1") + body(60, "part2"));
  expect(yield* allowance()).toEqual([50, 50]);
  write("a.ts", body(120, "one") + body(120, "two"));
  expect(yield* allowance()).toEqual([50, 50]);
  rmSync(join(root, "a.ts"));
  write("b.ts", body(120));
  expect(yield* allowance()).toEqual([120]);
  write("c.ts", body(120));
  expect(yield* allowance()).toEqual([50, 50]);
});

scenario(
  "distinct callbacks at repeated call sites survive reordering without sharing debt",
  function* () {
    const first = "check(() => {\n" + "one();\n".repeat(60) + "});\n";
    const second = "check(() => {\n" + "two();\n".repeat(65) + "});\n";
    yield* adopt(first + second);
    commit();
    write("a.ts", second + first);
    expect(yield* allowance()).toEqual([67, 62]);
    write("a.ts", first + first + second);
    expect(yield* allowance()).toEqual([50, 50, 67]);
  },
);
scenario("ambiguous callback sites cannot inherit one another's debt", function* () {
  const callback = "[1].map(() => {\n" + "// debt\n".repeat(60) + "});\n";
  yield* adopt(callback);
  commit();
  write("a.ts", "\n" + callback);
  expect(yield* allowance()).toEqual([62]);
  write("a.ts", callback + callback);
  expect(yield* allowance()).toEqual([50, 50]);
});

scenario("head-only and missing history cannot confer allowances", function* () {
  const { seed, record } = yield* adopt();
  write(decisions, record.replace(seed, "a".repeat(40)));
  commit();
  for (const headOnly of [false, true]) {
    const checked = yield* review(yield* open(headOnly));
    expect(checked.report.obligations).toContainEqual(
      expect.objectContaining({ clause: fn, outcome: "unverified" }),
    );
    expect(checked.report.complete).toBe(false);
  }
});

scenario("the base owner controls adoption, seed, rule set and explicit coverage", function* () {
  const { seed, from, record } = yield* adopt();
  for (const bad of [
    record.replace("team", "other"),
    record.replace(from, "b3:" + "1".repeat(64)),
    record.replace(seed, "HEAD"),
    record.replace(fn, "universal@1#module-dag"),
    record.replace(fn, file),
  ]) {
    write(decisions, bad);
    expect(yield* Effect.flip(open())).toMatchObject({ side: "head", path: decisions });
  }
  yield* Effect.flip(C.parseDecisionDocument("nested/" + decisions, record));
  write(decisions, record.replace("    - " + fn + "\n", ""));
  const adopted = commit();
  yield* Effect.flip(captureSeed(root, adopted, seed));
  write(decisions, record);
  yield* Effect.flip(open());
  write(decisions, record.replace(seed, adopted));
  yield* Effect.flip(open());
  rmSync(join(root, decisions));
  write("tenet.toml", toml + '\n[roles]\ntest=["a.ts"]');
  const project = yield* open();
  const checked = yield* review(project);
  expect(checked.manifest.inventory.policyChanges).toContainEqual(
    expect.objectContaining({ kind: "narrowed", lostSubjects: ["a.ts"] }),
  );
  expect(
    checked.report.findings.some((finding) => finding.clause.endsWith("#policy-authority")),
  ).toBe(true);
});

scenario("workspace debt shrinks independently and never covers siblings", function* () {
  const lines = (n: number) => "// work\n".repeat(n);
  yield* adopt(lines(350), "pkg/");
  const adoption = yield* review(yield* open());
  const item = adoption.manifest.inventory.items.find(
    (o) => o.clause === file && o.cell === "head/head" && o.target === "pkg/a.ts",
  );
  expect(item?.ratchet).toMatchObject({
    outcome: "debt",
    evidence: { nominal: 300, seed: 350, base: 350, allowed: 350 },
  });
  expect(adoption.report.findings).toMatchObject([{ path: "a.ts", clause: file }]);
  write("pkg/a.ts", lines(315));
  commit();
  write("pkg/a.ts", lines(316));
  const regression = yield* review(yield* open());
  expect(regression.report.findings.filter((f) => f.clause === file)).toHaveLength(2);
  write("pkg/a.ts", lines(315));
  rmSync(join(root, decisions));
  const strict = yield* review(yield* open());
  expect(strict.report.findings).toContainEqual(
    expect.objectContaining({ path: "pkg/a.ts", clause: file }),
  );
});

scenario(
  "nominated examples use the adopted requirements for their own prerequisites",
  function* () {
    yield* adopt();
    commit();
    write(path, contract.replace("owner: team", "owner: team\nexample: a.ts"));
    const project = yield* open();
    const example = project.head.policy.contracts[0];
    if (!example) throw new Error("Missing contract");
    const required = yield* C.examplePrerequisites(project, example, "head/head");
    const inventory = yield* C.compile(project, "all", "mechanical");
    const size = required.find((o) => o.clause === fn);
    if (!size) throw Error("Missing prerequisite");
    expect(size.ratchet?.evidence.allowed).toBe(120);
    expect(inventory.items).toContainEqual(size);
  },
);
