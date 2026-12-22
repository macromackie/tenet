import { gitScenario, scenario } from "../fixture.ts";
import { PackId } from "../../src/contracts/policy/tenet-config.ts";
import { ContractParseError, ContractSnapshotError } from "../../src/contracts/policy/errors.ts";
import * as C from "../../src/contracts/index.ts";
import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";

import { fingerprint } from "../../src/snapshot/index.ts";
const path = ".contracts/review/CONTRACT.md";
const policy =
  '---\nid: core.review\nkind: machine\nowner: team\ngoverns: ["!src/skip.ts","src/**"]\n---\n## Answer {#answer}\nReturn the result.';
function standard(id: PackId, count: number): C.Standard {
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
gitScenario(
  "upgrades keep inherited rows and compare new predicates against base code",
  function* ({ root, write, commit }) {
    yield* write("tenet.toml", config);
    yield* write("base.ts", "export const base=1");
    yield* commit();
    const packs = [...catalog, standard("universal@2", 6), standard("typescript@2", 6)];
    yield* write("tenet.toml", config.replaceAll("@1", "@2"));
    yield* write("new.ts", "export const added=1");
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, packs));
    expect(plan.rows).toHaveLength(25);
    expect(plan.changes).toEqual([]);
    const cells = plan.claims.filter((c) => c.row === "typescript@2#rule-0");
    expect(cells.map((c) => c.cell).sort()).toEqual(["head/base", "head/head"]);
    const before = cells.find((c) => c.cell === "head/base");
    expect(before?.blocking).toBe(false);
    const baseFiles = plan.paths.find((s) => s.id === before?.governed)?.paths;
    expect(baseFiles).toEqual(["base.ts", "tenet.toml"]);
    yield* commit();
    yield* write("tenet.toml", config);
    const downgrade = yield* C.plan(yield* C.openProject({ root, base: null }, packs));
    expect(downgrade.changes.map((c) => c.clause)).toEqual(["typescript@2", "universal@2"]);
    expect(downgrade.rows.filter((r) => r.removed)).toHaveLength(12);
  },
);
gitScenario(
  "ten authored contracts and thirteen adopted rules yield 23 rows and one 79-file behavior claim",
  function* ({ root, write, commit }) {
    yield* write("tenet.toml", config);
    yield* write(path, policy);
    for (let i = 0; i < 9; i++)
      yield* write(".contracts/doc" + i + "/CONTRACT.md", policy.replace("core.review", "doc" + i));
    for (let i = 0; i < 79; i++) yield* write("src/p" + i + ".ts", "export const n=" + i);
    yield* write("src/skip.ts", "export const x=0");
    yield* commit();
    const clean = yield* C.plan(yield* C.openProject({ root, base: null }, catalog));
    expect(clean.rows).toHaveLength(23);
    expect(clean.claims.every((c) => c.disposition === "unaffected")).toBe(true);
    yield* write("src/p1.ts", "export const n=999");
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
    const json = JSON.stringify(plan);
    expect(json.split('"src/p5.ts"')).toHaveLength(2);
    const archived = Schema.decodeUnknownSync(Schema.fromJsonString(C.ArchivedPlan))(json);
    const worker = Schema.decodeUnknownSync(C.ChecklistPlan, { onExcessProperty: "error" })(
      structuredClone(plan),
    );
    expect(archived.id).toBe(plan.id);
    expect(archived.sets).toEqual(plan.sets);
    expect(worker.paths).toEqual(plan.paths);
    expect(worker.claims).toEqual(plan.claims);
    const { id, ...body } = plan;
    const missing = { ...body, subjectSets: [] };
    const changed = fingerprint(["tenet.plan/4", missing]);
    expect(changed).not.toBe(id);
    expect(() => Schema.decodeUnknownSync(C.ArchivedPlan)({ ...missing, id: changed })).toThrow();
    const all = audit.claims.find((c) => c.id === claim?.id);
    expect(audit.paths.find((s) => s.id === all?.impact)?.paths).toHaveLength(79);
    expect(Schema.is(C.ChecklistPlan)(plan)).toBe(true);
    expect((yield* C.plan(project)).id).toBe(plan.id);
  },
);
scenario(
  "only compact wire plans can enter history, even with valid earlier fingerprints",
  function* ({ root, write }) {
    yield* write(path, policy);
    yield* write("src/file.ts", "export const value=1");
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
    expect(() => decode({ ...payload, id })).toThrow();
    const prior = sets.map(({ members }) => ({
      members,
      id: fingerprint(["subjects/2", members]),
    }));
    const runtime = {
      ...payload,
      schema: "tenet.plan/3",
      paths,
      sets: prior,
      claims: claims.map((c) => ({ ...c, subjects: prior[0]?.id ?? c.subjects })),
    };
    const seal = fingerprint(["tenet.plan/3", runtime]);
    const validate = Schema.decodeUnknownSync(C.ChecklistPlan);
    expect(validate({ ...runtime, id: seal }).id).toBe(seal);
    expect(() => validate({ ...runtime, id: seal, paths: [] })).toThrow();
    expect(() => decode({ ...runtime, id: seal })).toThrow();
  },
);

gitScenario(
  "absence of adoption, missing literals and removed standards cannot silently pass",
  function* ({ root, write, commit }) {
    const empty = yield* C.plan(yield* C.openProject({ root, base: null }, catalog));
    expect(empty.rows).toHaveLength(0);
    expect(empty.gaps.length).toBeGreaterThan(0);
    yield* write(path, policy.replace("src/**", "src/absent.ts"));
    yield* write("tenet.toml", config);
    yield* commit();
    rmSync(join(root, "tenet.toml"));
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, catalog));
    expect(plan.rows.filter((row) => row.removed)).toHaveLength(13);
    expect(plan.claims.find((c) => c.clause === "core.review#answer")?.disposition).toBe("gap");
  },
);
gitScenario(
  "an unreadable comparison is a gap but invalid proposed policy is rejected",
  function* ({ root, write, commit }) {
    yield* write(path, "broken");
    yield* commit();
    expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
      ContractParseError,
    );
    yield* write(path, policy.replace("kind:", "replaces: {answer: [unknown#old]}\nkind:"));
    yield* write("src/a.ts", "export const x=1");
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    expect(plan.gaps[0]).toContain("base policy");
  },
);
gitScenario(
  "ignored generated inputs reopen resolver consumers while unrelated prose stays unaffected",
  function* ({ root, write, commit }) {
    yield* write(path, policy);
    yield* write(
      ".contracts/docs/CONTRACT.md",
      policy.replace("core.review", "docs").replace("src/**", "docs/**"),
    );
    yield* write("docs/a.md", "intro");
    yield* write("docs/independent.ts", "export const independent=true");
    yield* write(
      "tenet.toml",
      config.replace('["universal@1","typescript@1"]', "[]") +
        '[roles]\ngenerated=["out/types.ts","other/*.ts"]\n',
    );
    yield* write(".gitignore", "out/");
    yield* write("src/app.ts", "import '../out/types'");
    yield* commit();
    const baseline = yield* C.openProject({ root, base: null }, []);
    yield* write("out/types.ts", "export type Key=string");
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

gitScenario(
  "a moved or deleted member reopens its prior scope even when other members remain",
  function* ({ root, write, commit }) {
    yield* write(path, policy);
    yield* write("src/first.ts", "export const a=1");
    yield* write("src/keep.ts", "export const b=2");
    yield* write(
      ".contracts/docs/CONTRACT.md",
      policy.replace("core.review", "docs").replace("src/**", "docs/**"),
    );
    yield* write("docs/intro.md", "intro");
    yield* commit();
    rmSync(join(root, "src/first.ts"));
    const deleted = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    const claim = deleted.claims.find((c) => c.row === "core.review");
    expect(claim?.disposition).toBe("review");
    expect(deleted.paths.find((s) => s.id === claim?.impact)?.paths).toContain("src/first.ts");
    expect(deleted.claims.find((c) => c.row === "docs")?.disposition).toBe("unaffected");
    yield* write("docs/moved.ts", "export const a=1");
    const moved = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    expect(moved.claims.every((c) => c.disposition === "review")).toBe(true);
  },
);
gitScenario(
  "edits to inherited compiler settings invalidate their consumers",
  function* ({ root, write, commit }) {
    yield* write(path, policy);
    yield* write("src/a.ts", "export const a=1");
    yield* write("tsconfig.json", '{"extends":"./settings/common.json"}');
    yield* write("settings/common.json", '{"compilerOptions":{"strict":true}}');
    yield* commit();
    yield* write("settings/common.json", '{"compilerOptions":{"strict":false}}');
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    expect(plan.paths.find((s) => s.id === plan.claims[0]?.impact)?.paths).toContain(
      "settings/common.json",
    );
    expect(plan.claims[0]?.disposition).toBe("review");
  },
);

gitScenario(
  "an adopted authority rule references the affected contract's single predicate",
  function* ({ root, write, commit }) {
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
    yield* write(path, policy);
    yield* write("src/a.ts", "export const x=1");
    yield* write("tenet.toml", config.replace(',"typescript@1"', ""));
    yield* commit();
    yield* write(path, policy.replace("Return", "Always return"));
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
gitScenario(
  "a resolved ref without shared history leaves an explicit comparison gap",
  function* ({ git, root, write, commit }) {
    yield* write("prior.ts", "export const prior=1");
    const prior = yield* commit();
    yield* git("checkout", "-q", "--orphan", "unrelated");
    yield* write(path, policy);
    yield* write("src/a.ts", "export const a=1");
    yield* commit();
    const project = yield* C.openProject({ root, base: prior }, []);
    expect(project.revision.baseSha).toBeNull();
    expect((yield* C.plan(project)).gaps[0]).toContain("merge base");
    expect(yield* Effect.flip(C.openProject({ root, base: "no-such-ref" }, []))).toBeInstanceOf(
      ContractSnapshotError,
    );
  },
);
