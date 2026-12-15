import { afterEach, beforeEach, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as C from "../src/contracts/index.ts";
import * as S from "../src/snapshot/index.ts";
import { status } from "../src/guide/index.ts";
import { analyzers, applySync, planSync, standards } from "../src/packs/index.ts";

let root: string;
const path = ".contracts/design/CONTRACT.md";
const legacy = "[budget]\nusd = 0\n[pack]\nuse = []";
const current = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const policy =
  '---\nid: design\nkind: machine\nowner: team\ngoverns: ["src/**"]\n---\n## Design {#api}';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-migration-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

function write(file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
function git(...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return result.stdout.toString().trim();
}
function open(options: Partial<C.Open> = {}) {
  return C.openProject({ root, base: null, overlay: [], cache: null, ...options }, standards);
}

scenario("legacy settings block replacement while malformed v1 stays invalid", function* () {
  write("tenet.toml", legacy);
  const project = yield* open({ allowLegacy: true, headOnly: true });
  const plan = yield* planSync(project.head);
  expect(plan.health.legacy_config).toEqual(["budget", "pack"]);
  expect(plan.blocking_conflicts).not.toHaveLength(0);
  expect(plan.changed).toBe(true);
  expect((yield* C.parseConfig(plan.after)).version).toBe(1);
  expect(yield* applySync(root, plan)).toBe("unchanged");
  expect(plan.written).toBe(false);
  expect(readFileSync(join(root, "tenet.toml"), "utf8")).toBe(legacy);
  const summary = yield* status(project, null, null);
  expect(summary.repository?.health?.legacy_config).toEqual(["budget", "pack"]);
  for (const invalid of ["[budget", "version = 1\n" + legacy, current + "\n[extra]", "version=2"]) {
    expect(yield* Effect.flip(C.inspectConfig(invalid))).toBeInstanceOf(C.ContractConfigError);
  }
});

scenario("sync reports the write separately from the proposed diff", function* () {
  const plan = yield* planSync((yield* open()).head);
  expect(plan).toMatchObject({ changed: true, written: false, blocking_conflicts: [] });
  expect(existsSync(join(root, "tenet.toml"))).toBe(false);
  expect(yield* applySync(root, plan)).toBe("updated");
  expect(plan.written).toBe(true);
  const repeat = yield* planSync((yield* open()).head);
  expect(repeat).toMatchObject({ changed: false, written: false });
});

function legacyFiles() {
  const scopes = [
    "governs: src/**",
    'governs: ["src/**"]',
    'governs:\n  - "src/**"',
    "paths: src/**",
  ];
  for (const [i, kind] of ["machine", "package", "boundary", "function"].entries()) {
    write(
      ".contracts/" + i + "/CONTRACT.md",
      [
        "---",
        "name: function-size",
        "id: old" + i,
        "description: Preserve",
        "owner: original",
        "kind: " + kind,
        scopes[i],
        "---",
        "```md",
        "### Local adaptations",
        "```",
        "~~~",
        "## Local adaptations",
        "~~~",
        i ? "#".repeat(i === 3 ? 6 : i + 1) + " Local adaptations" : "",
        i ? "Keep functions under 50 lines." : "",
      ].join("\n"),
    );
  }
  write(".contracts/duplicate/CONTRACT.md", "---\nname: repeated\ngoverns: x\ngoverns: y\n---\n");
  write(path, "---\nname: contract-maintenance\n---\n");
  write(".contracts/mixed/CONTRACT.md", "---\nname: mixed\npaths: x\ngoverns: y\n---\n");
}

scenario(
  "scope, identity and kinds survive 0.56 migration without inferred retirement",
  function* () {
    legacyFiles();
    const { head } = yield* open({ allowLegacy: true, headOnly: true });
    const report = yield* C.inspectLegacy(head, head.runtime);
    expect(report.contracts.map((c) => c.proposedGoverns)).toEqual([
      ["src/**"],
      ["src/**"],
      ["src/**"],
      ["src/**"],
      [],
      [],
      [],
    ]);
    expect(report.issues).toHaveLength(3);
    expect(report.contracts.slice(0, 4).map((c) => c.proposedKind)).toEqual([
      "machine",
      "package",
      "boundary",
      "function",
    ]);
    expect(report.contracts[0]).toMatchObject({
      hasLocalAdaptations: false,
      candidate_overlaps: [],
      proposedId: "old0",
      description: "Preserve",
    });
    for (const c of report.contracts.slice(1, 4)) {
      expect(c.hasLocalAdaptations).toBe(true);
      expect(c.candidate_overlaps[0]?.clause).toBe("universal@1#function-ceiling");
    }
  },
);

scenario(
  "exclusions subtract only from included files and narrowing retains prior checks",
  function* () {
    write(path, policy.replace('"src/**"', '"src/**","lib/**"'));
    for (const name of ["src/x.ts", "src/y.test.ts", "lib/b.ts", "other.ts"]) write(name, "");
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
    const patterns = ["!**/*.test.ts", "src/**", "lib/**", "gone/**", "!other.ts"];
    write(path, policy.replace('["src/**"]', JSON.stringify(patterns)));
    const project = yield* open();
    const inv = yield* C.compile(project, "all", "mechanical");
    expect(inv.policyChanges?.[0]).toMatchObject({
      kind: "narrowed",
      lostSubjects: ["src/y.test.ts"],
    });
    expect(
      inv.omitted
        ?.filter((o) => o.cell === "head/head" && o.clause === "design#api")
        .flatMap((o) => o.subjects),
    ).toEqual(["lib/b.ts", "src/x.ts"]);
    const { health } = yield* planSync(project.head);
    expect(health.scopes[0]?.matched).toBe(2);
    expect(health.unmatched_includes[0]?.glob).toBe("gone/**");
    expect(health.ineffective_exclusions[0]?.glob).toBe("!other.ts");
    for (const globs of [
      ["!src/**"],
      ["src/**", "!../escape"],
      ["x", "!!y"],
      ["x", "!/etc"],
      ["x", "!"],
    ]) {
      expect(
        yield* Effect.flip(
          C.parseContract(path, policy.replace('["src/**"]', JSON.stringify(globs))),
        ),
      ).toBeInstanceOf(C.ContractParseError);
    }
    write(path, policy.replace('["src/**"]', '["src/**","!src/**"]'));
    expect((yield* planSync((yield* open()).head)).health.empty_scopes).toEqual(["design"]);
  },
);

scenario(
  "legacy Git base has exact provenance and head-only checks retain a comparison gap",
  function* () {
    git("init", "-q");
    write("tenet.toml", legacy);
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "legacy");
    write("tenet.toml", current);
    write(path, policy);
    write("src/a.ts", "export const a = 1;");
    expect(yield* Effect.flip(open())).toMatchObject({
      side: "base",
      revision: git("rev-parse", "HEAD"),
      path: "tenet.toml",
    });
    const project = yield* open({ headOnly: true });
    const inv = yield* C.compile(project, "all", "mechanical");
    expect(inv.comparison).toBe("head-only");
    expect(inv.items.some((item) => item.clause.endsWith("#canonical-examples"))).toBe(false);
    const gap = inv.items.find((item) => item.scope === "comparison");
    if (!gap) throw Error("No comparison obligation");
    const get: C.Analysis["read"]["get"] = (query, input) =>
      Effect.map(project.head.runtime.run(query, input), (t) => t.value);
    expect((yield* analyzers.inspect({ ...project.head, read: { get } }, gap)).gap).toMatch(
      /comparison base/u,
    );
    yield* Effect.flip(C.compile(project, "changed", "mechanical"));
    yield* Effect.flip(C.compile(project, "all", "full"));
    yield* Effect.flip(open({ headOnly: true, base: "HEAD" }));
    write(path, "Invalid");
    expect(yield* Effect.flip(open({ headOnly: true }))).toMatchObject({
      side: "head",
      revision: "working tree",
      path,
    });
  },
);

scenario("role conflicts fail and health agrees across status, sync and check", function* () {
  write("tenet.toml", current + '\n[roles]\ntest=["**/*.ts"]\ntooling=["src/**"]');
  write("src/a.ts", "export function a() {}");
  expect(yield* Effect.flip(open())).toBeInstanceOf(C.ContractConfigError);
  for (const value of ["[]", '["a","a"]', '["../a"]', '["!a"]'])
    yield* Effect.flip(C.parseConfig(current + "\n[roles]\ntest=" + value));
  const adopted = current.replace('"universal@1"', '"universal@1","typescript@1"');
  write("tenet.toml", adopted + '\n[roles]\ntest=["src/**"]');
  write("tsconfig.json", '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}');
  write("package.json", "{}");
  write("svc/go.mod", "module app");
  for (const name of ["a", "b", "c", "d"]) write("tools/" + name + ".py", "");
  const project = yield* open();
  const plan = yield* planSync(project.head);
  const inv = yield* C.compile(project, "all", "mechanical");
  const authority = inv.items.find(
    (o) => o.cell === "head/head" && o.clause.endsWith("#policy-authority"),
  );
  if (!authority) throw Error("Missing repository authority");
  const get: C.Analysis["read"]["get"] = (q, i) =>
    Effect.map(project.head.runtime.run(q, i), (t) => t.value);
  const observation = yield* analyzers.inspect({ ...project.head, read: { get } }, authority);
  expect(observation.support).toMatchObject({ health: plan.health });
  expect((yield* status(project, null, null)).repository?.health).toEqual(plan.health);
  expect(plan.language_counts).toEqual({
    unsupported_roots: 1,
    standalone_roots: 1,
    standalone_files: 4,
  });
  expect(plan.selected.some((s) => s.id === "python@1")).toBe(false);
  expect(plan.health.languages).toContainEqual({
    language: "go",
    roots: ["svc"],
    standalone: [],
    status: "unsupported",
  });
  expect(plan.health.languages.find((l) => l.language === "python")?.standalone).toHaveLength(4);
  expect(inv.items.some((o) => o.target === "src/a.ts" && o.clause.endsWith("-ceiling"))).toBe(
    false,
  );
});

scenario(
  "topology inputs resolve inside the scope root and bind effective requirements",
  function* () {
    const nested = "ws/" + path;
    write(nested, policy.replace("kind:", "topology: dependencies.json\nkind:"));
    write("ws/dependencies.json", "{}");
    const first = (yield* open()).head.policy;
    write("ws/dependencies.json", '{"layers":[]}');
    const next = (yield* open()).head.policy;
    expect(first.digest).not.toBe(next.digest);
    expect(yield* C.effectiveRequirement(first, "design#api")).not.toBe(
      yield* C.effectiveRequirement(next, "design#api"),
    );
  },
);

scenario(
  "working inventory tracks deletes, staged moves, ignored files and untracked additions",
  function* () {
    git("init", "-q");
    write("deleted", "remove");
    write("old", "move");
    write(".gitignore", "ignored");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
    git("mv", "old", "new");
    rmSync(join(root, "deleted"));
    write("ignored", "ignored");
    write("untracked\nfile", "new");
    const files = yield* S.inventory(root);
    expect(files.paths).toEqual([".gitignore", "new", "untracked\nfile"]);
    expect(files.changed).toContain("untracked\nfile");
    expect(files.tracked).toContain("deleted");
    const rev = yield* S.capture(root, null);
    expect((yield* S.overlay(rev, [])).baseSha).toBe(git("rev-parse", "HEAD"));
  },
);
