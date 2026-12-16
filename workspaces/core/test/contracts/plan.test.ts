import * as C from "../../src/contracts/index.ts";
import { test, expect, afterEach, beforeEach } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { Effect, type Scope } from "effect";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-foundation-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function write(path: string, text: string | Uint8Array) {
  const name = join(root, path);
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, text);
}
function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}
function git(...args: string[]) {
  const cmd = Bun.spawnSync(
    [
      "git",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd: root },
  );
  expect(cmd.exitCode, cmd.stderr.toString()).toBe(0);
  return cmd.stdout.toString().trim();
}
function commit() {
  git("add", "-A");
  git("commit", "--no-gpg-sign", "-qm", "fixture");
  return git("rev-parse", "HEAD");
}

import { fingerprint } from "../../src/snapshot/index.ts";
import { Schema } from "effect";
const path = ".contracts/review/CONTRACT.md";
const policy =
  '---\nid: core.review\nkind: machine\nowner: team\ngoverns: ["!src/skip.ts","src/**"]\n---\n## Answer {#answer}\nReturn the result.';
function standard(id: C.PackId, count: number): C.Standard {
  const rules: C.Rule[] = Array.from(Array.from({ length: count }).keys(), (k) => ({
    clause: id + "#rule-" + k,
    scope: "repository",
    domain: "repository",
    text: "Inspect",
    tool: null,
  }));
  return { id, rules, digest: fingerprint([id, rules]) };
}
const catalog = [standard("universal@1", 8), standard("typescript@1", 5), standard("python@1", 3)];
const config =
  'version=1\n[pack]\nuse=["universal@1","typescript@1"]\n[policy]\nprofile="strict"\n';
scenario("upgrades keep inherited rows and compare new predicates against base code", function* () {
  git("init", "-q");
  write("tenet.toml", config);
  write("base.ts", "export const base=1");
  commit();
  const packs = [...catalog, standard("universal@2", 6), standard("typescript@2", 6)];
  write("tenet.toml", config.replaceAll("@1", "@2"));
  write("new.ts", "export const added=1");
  const plan = yield* C.plan(yield* C.openProject({ root, base: null }, packs));
  expect(plan.rows).toHaveLength(25);
  expect(plan.changes).toEqual([]);
  const cells = plan.claims.filter((c) => c.row === "typescript@2#rule-0");
  expect(cells.map((c) => c.cell).sort()).toEqual(["head/base", "head/head"]);
  const before = cells.find((c) => c.cell === "head/base");
  expect(before?.blocking).toBe(false);
  const baseFiles = plan.paths.find((s) => s.id === before?.governed)?.paths;
  expect(baseFiles).toEqual(["base.ts", "tenet.toml"]);
  commit();
  write("tenet.toml", config);
  const downgrade = yield* C.plan(yield* C.openProject({ root, base: null }, packs));
  expect(downgrade.changes.map((c) => c.clause)).toEqual(["typescript@2", "universal@2"]);
  expect(downgrade.rows.filter((r) => r.removed)).toHaveLength(12);
});
scenario(
  "ten authored contracts and thirteen adopted rules yield 23 rows and one 79-file behavior claim",
  function* () {
    git("init", "-q");
    write("tenet.toml", config);
    write(path, policy);
    for (let i = 0; i < 9; i++)
      write(".contracts/doc" + i + "/CONTRACT.md", policy.replace("core.review", "doc" + i));
    for (let i = 0; i < 79; i++) write("src/p" + i + ".ts", "export const n=" + i);
    write("src/skip.ts", "export const x=0");
    commit();
    const clean = yield* C.plan(yield* C.openProject({ root, base: null }, catalog));
    expect(clean.rows).toHaveLength(23);
    expect(clean.claims.every((c) => c.disposition === "unaffected")).toBe(true);
    write("src/p1.ts", "export const n=999");
    const project = yield* C.openProject({ root, base: null }, catalog);
    const plan = yield* C.plan(project);
    const claims = plan.claims.filter((c) => c.clause === "core.review#answer");
    expect(claims).toHaveLength(1);
    const [claim] = claims;
    expect(claim?.quantifier).toBe("behavior");
    expect(plan.paths.find((s) => s.id === claim?.governed)?.paths).toHaveLength(79);
    expect(plan.paths.find((s) => s.id === claim?.impact)?.paths).toEqual(["src/p1.ts"]);
    expect(plan.sets.find((s) => s.id === claim?.subjects)?.members).toHaveLength(79);
    const audit = yield* C.plan(project, "all");
    const all = audit.claims.find((c) => c.id === claim?.id);
    expect(audit.paths.find((s) => s.id === all?.impact)?.paths).toHaveLength(79);
    expect(Schema.is(C.ChecklistPlan)(plan)).toBe(true);
    expect((yield* C.plan(project)).id).toBe(plan.id);
  },
);
scenario("existing inline plans retain their sealed identity after path interning", function* () {
  write(path, policy);
  write("src/file.ts", "export const value=1");
  const { claims, paths, rows, scope, sets, changes, gaps } = yield* C.plan(
    yield* C.openProject({ root, base: null }, []),
    "all",
  );
  const inline = claims.map((c) => ({
    ...c,
    governed: paths.find((p) => p.id === c.governed)?.paths ?? [],
    impact: paths.find((p) => p.id === c.impact)?.paths ?? [],
  }));
  const payload = { schema: "tenet.plan/2", claims: inline, rows, scope, sets, changes, gaps };
  const id = fingerprint(["tenet.plan/2", payload]);
  const decode = Schema.decodeUnknownSync(C.ArchivedPlan);
  const archived = decode({ ...payload, id });
  expect(archived.id).toBe(id);
  expect(archived.claims).toEqual(claims);
  expect(archived.paths).toEqual(paths);
  expect(() => decode({ ...payload, id, gaps: ["changed"] })).toThrow();
});

scenario(
  "absence of adoption, missing literals and removed standards cannot silently pass",
  function* () {
    git("init", "-q");
    const empty = yield* C.plan(yield* C.openProject({ root, base: null }, catalog));
    expect(empty.rows).toHaveLength(0);
    expect(empty.gaps.length).toBeGreaterThan(0);
    write(path, policy.replace("src/**", "src/absent.ts"));
    write("tenet.toml", config);
    commit();
    rmSync(join(root, "tenet.toml"));
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, catalog));
    expect(plan.rows.filter((row) => row.removed)).toHaveLength(13);
    expect(plan.claims.find((c) => c.clause === "core.review#answer")?.disposition).toBe("gap");
  },
);
scenario("an unreadable comparison is a gap but invalid proposed policy is rejected", function* () {
  git("init", "-q");
  write(path, "broken");
  commit();
  expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
    C.ContractParseError,
  );
  write(path, policy.replace("kind:", "replaces: {answer: [unknown#old]}\nkind:"));
  write("src/a.ts", "export const x=1");
  const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
  expect(plan.gaps[0]).toContain("base policy");
});
scenario(
  "ignored generated inputs reopen resolver consumers while unrelated prose stays unaffected",
  function* () {
    git("init", "-q");
    write(path, policy);
    write(
      ".contracts/docs/CONTRACT.md",
      policy.replace("core.review", "docs").replace("src/**", "docs/**"),
    );
    write("docs/a.md", "intro");
    write("docs/independent.ts", "export const independent=true");
    write(
      "tenet.toml",
      config.replace('["universal@1","typescript@1"]', "[]") +
        '[roles]\ngenerated=["out/types.ts","other/*.ts"]\n',
    );
    write(".gitignore", "out/");
    write("src/app.ts", "import '../out/types'");
    commit();
    const baseline = yield* C.openProject({ root, base: null }, []);
    write("out/types.ts", "export type Key=string");
    const project = yield* C.openProject({ root, base: null }, []);
    expect(project.head.snapshot.file("out/types.ts")).toBeNull();
    expect(project.head.snapshot.projectedFile("out/types.ts")).toBeTruthy();
    expect((yield* C.plan(project)).claims.every((c) => c.disposition === "unaffected")).toBeTrue();
    const plan = yield* C.plan(project, "changed", baseline.head.snapshot.manifest);
    expect(plan.claims.find((c) => c.row === "core.review")?.disposition).toBe("review");
    expect(plan.claims.find((c) => c.row === "docs")?.disposition).toBe("unaffected");
    rmSync(join(root, "out/types.ts"));
    const absent = yield* C.plan(
      yield* C.openProject({ root, base: null }, []),
      "changed",
      project.head.snapshot.manifest,
    );
    expect(absent.claims.find((c) => c.row === "docs")?.disposition).toBe("unaffected");
    expect(absent.claims.find((c) => c.row === "core.review")?.disposition).toBe("review");
  },
);

scenario(
  "a moved or deleted member reopens its prior scope even when other members remain",
  function* () {
    git("init", "-q");
    write(path, policy);
    write("src/first.ts", "export const a=1");
    write("src/keep.ts", "export const b=2");
    write(
      ".contracts/docs/CONTRACT.md",
      policy.replace("core.review", "docs").replace("src/**", "docs/**"),
    );
    write("docs/intro.md", "intro");
    commit();
    rmSync(join(root, "src/first.ts"));
    const deleted = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    const claim = deleted.claims.find((c) => c.row === "core.review");
    expect(claim?.disposition).toBe("review");
    expect(deleted.paths.find((s) => s.id === claim?.impact)?.paths).toContain("src/first.ts");
    expect(deleted.claims.find((c) => c.row === "docs")?.disposition).toBe("unaffected");
    write("docs/moved.ts", "export const a=1");
    const moved = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    expect(moved.claims.every((c) => c.disposition === "review")).toBe(true);
  },
);
scenario("edits to inherited compiler settings invalidate their consumers", function* () {
  git("init", "-q");
  write(path, policy);
  write("src/a.ts", "export const a=1");
  write("tsconfig.json", '{"extends":"./settings/common.json"}');
  write("settings/common.json", '{"compilerOptions":{"strict":true}}');
  commit();
  write("settings/common.json", '{"compilerOptions":{"strict":false}}');
  const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
  expect(plan.paths.find((s) => s.id === plan.claims[0]?.impact)?.paths).toContain(
    "settings/common.json",
  );
  expect(plan.claims[0]?.disposition).toBe("review");
});

scenario(
  "an adopted authority rule references the affected contract's single predicate",
  function* () {
    git("init", "-q");
    const id = "universal@1#policy-authority";
    const authority: C.Standard = {
      id: "universal@1",
      digest: fingerprint(id),
      rules: [
        {
          clause: id,
          domain: "repository",
          scope: "repository",
          text: "Preserve policy",
          tool: null,
        },
      ],
    };
    write(path, policy);
    write("src/a.ts", "export const x=1");
    write("tenet.toml", config.replace(',"typescript@1"', ""));
    commit();
    write(path, policy.replace("Return", "Always return"));
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, [authority]));
    const predicates = plan.claims.filter(
      (c) => c.binding.kind === "embedded" && c.binding.rule === id,
    );
    expect(predicates).toHaveLength(1);
    const [approval] = predicates;
    if (!approval) return yield* Effect.die("Missing approval");
    expect(approval.row).toBe("core.review");
    expect(plan.rows.find((r) => r.id === id)?.claims).toEqual([approval.id]);
    expect(plan.rows.find((r) => r.id === "core.review")?.claims).toContain(approval.id);
    expect(Schema.is(C.ChecklistPlan)(plan)).toBe(true);
    const { id: oldId, ...payload } = plan;
    const broken = { ...payload, sets: [] };
    const nextId = fingerprint(["tenet.plan/3", broken]);
    expect(nextId).not.toBe(oldId);
    expect(Schema.is(C.ChecklistPlan)({ ...broken, id: nextId })).toBe(false);
  },
);
scenario("a resolved ref without shared history leaves an explicit comparison gap", function* () {
  git("init", "-q");
  write("prior.ts", "export const prior=1");
  const prior = commit();
  git("checkout", "-q", "--orphan", "unrelated");
  write(path, policy);
  write("src/a.ts", "export const a=1");
  commit();
  const project = yield* C.openProject({ root, base: prior }, []);
  expect(project.revision.baseSha).toBeNull();
  expect((yield* C.plan(project)).gaps[0]).toContain("merge base");
  expect(yield* Effect.flip(C.openProject({ root, base: "no-such-ref" }, []))).toBeInstanceOf(
    C.ContractSnapshotError,
  );
});
