import { gitScenario, scenario, functionBody as body } from "../fixture.ts";
import { adoptionPreview } from "../../src/contracts/policy/ceiling-adoption.ts";
import { ContractDecisionError } from "../../src/contracts/policy/errors.ts";
import { effectiveRequirement } from "../../src/contracts/policy/requirements.ts";
import { Effect } from "effect";
import * as C from "../../src/contracts/index.ts";
import { test, expect } from "bun:test";
import { hashBytes, fingerprint } from "../../src/snapshot/index.ts";
const rule = "universal@1#function-ceiling";
import { config } from "../tools/probe.ts";
import { standards } from "../../src/tools/index.ts";
const open = (root: string) => C.openProject({ root, base: null }, standards);
const decisions = ".contracts/decisions.yaml";
scenario(
  "preview policy digests preserve omitted legacy and ratchet fields",
  function* ({ root, write }) {
    const ceiling_ratchet = {
      id: "debt",
      owner: "team",
      authority: "api#size",
      from: fingerprint("from"),
      seed: "a".repeat(40),
      rules: [rule] as const,
      reason: "Reduce debt",
    };
    for (const legacy of [false, true]) {
      if (legacy) yield* write("tenet.toml", "[budget]\nusd=1");
      for (const debt of [false, true]) {
        const record = debt ? { ceiling_ratchet } : {};
        yield* write(decisions, JSON.stringify({ decisions: [], ...record }));
        const { policy } = yield* C.openPreview(root, []);
        const expected = {
          config: null,
          ...(legacy ? { legacy_config: ["budget"] } : {}),
          contracts: [],
          packs: [],
          topology: null,
          decisions: [],
          ...record,
        };
        expect(policy).toStrictEqual({ ...expected, digest: fingerprint(["policy/2", expected]) });
      }
    }
  },
);
gitScenario(
  "only the authority workspace inherits the smaller seed and base measurement",
  function* ({ root, write, commit }) {
    yield* write("tenet.toml", config("universal@1"));
    yield* write(
      "app/.contracts/size/CONTRACT.md",
      '---\nid: api\nkind: package\nowner: team\ngoverns: ["*.ts"]\n---\n## Size {#size}\nStay small.',
    );
    yield* write("app/a.ts", body(72));
    yield* write("sibling/b.ts", body(72));
    const seed = yield* commit();
    const from = yield* effectiveRequirement((yield* open(root)).head.policy, "api#size");
    const record =
      "decisions: []\nceiling_ratchet:\n  id: debt\n  owner: team\n  authority: api#size\n  from: " +
      from +
      "\n  seed: " +
      seed +
      "\n  rules: [" +
      rule +
      "]\n  reason: Reduce debt";
    yield* write(decisions, record);
    yield* write("app/a.ts", body(60));
    const later = yield* commit();
    yield* write("tenet.toml", config("universal@2"));
    yield* write("app/a.ts", body(61));
    yield* write("app/new.ts", body(61));
    const result = yield* C.plan(yield* open(root), "all");
    const id = result.claims.find((c) => c.row === rule && c.cell === "head/head")?.subjects;
    const members = result.sets.find((s) => s.id === id)?.members ?? [];
    expect(members.find((m) => m.path === "app/a.ts")?.ratchet).toMatchObject({
      evidence: { allowed: 60, actual: 61, seed: 72 },
      outcome: "violated",
    });
    expect(members.find((m) => m.path === "app/new.ts")?.ratchet?.evidence.allowed).toBe(50);
    expect(members.find((m) => m.path === "sibling/b.ts")?.ratchet).toBeNull();
    for (const invalid of [
      record.replace(seed, later),
      record.replace(rule, rule + ", universal@1#file-ceiling"),
      record.replace(from, fingerprint("obsolete")),
    ]) {
      yield* write(decisions, invalid);
      expect(yield* Effect.flip(open(root))).toBeInstanceOf(ContractDecisionError);
    }
    const preview = yield* adoptionPreview(yield* C.openPreview(root, standards));
    expect(preview.active).toBe(false);
    expect(preview.covered).toBe(0);
    expect(preview.gaps.join(" ")).toContain(from);
    expect(preview.gaps.join(" ")).toContain(fingerprint("obsolete"));
  },
);
test("an unavailable seed cannot grant debt", () => {
  const context = C.calculateRatchet({
    seed: undefined,
    base: 72,
    actual: 61,
    nominal: 50,
    role: "production",
    role_reason: "source",
    authority: "api#size",
  });
  expect(context.outcome).toBe("unverified");
  expect(context.evidence.allowed).toBe(50);
});

test("plan fingerprints preserve canonical bytes across key order and UTF-8 chunk boundaries", () => {
  const text = "a".repeat(8191) + '😃\n\\"\ud800' + "界".repeat(10000);
  const leaf = [null, -0, true, 1e-7, text, "x".repeat(8191) + "\ud800😃"];
  const nested = { z: leaf, "2": 2, "10": 10, a: { Ω: text, A: false } };
  const expected =
    '{"10":10,"2":2,"a":{"A":false,"Ω":' +
    JSON.stringify(text) +
    '},"z":' +
    JSON.stringify(leaf) +
    "}";
  const canonical = "[" + [expected, expected].join(",") + "]";
  expect(fingerprint([nested, nested])).toBe(hashBytes(new TextEncoder().encode(canonical)));
});

scenario(
  "equivalent scopes reuse the frozen path vector and subject objects",
  function* ({ root, write }) {
    yield* write("a.ts", "export const a = 1;");
    yield* write("b.ts", "export const b = 2;");
    const { head } = yield* open(root);
    const paths = head.snapshot.glob("**/*");
    expect(paths).toBe(head.snapshot.glob("**/*"));
    expect(Object.isFrozen(paths)).toBe(true);
    const members = yield* C.pathsFor(head, head.policy, paths);
    expect(yield* C.pathsFor(head, head.policy, [...paths])).toBe(members);
    expect(Object.isFrozen(members)).toBe(true);
    expect(Object.isFrozen(members[0])).toBe(true);
    const subset = yield* C.pathsFor(head, head.policy, ["a.ts"]);
    expect(subset[0]).toBe(members[0]);
  },
);

gitScenario(
  "changed ceilings measure only selected files and leave a later audit complete",
  function* ({ root, write, commit }) {
    yield* write("tenet.toml", config("universal@1"));
    yield* write("a.ts", body(45));
    yield* write("b.ts", body(72));
    yield* commit();
    yield* write("a.ts", body(51));
    const project = yield* open(root);
    const measured = new Set<string>();
    const graph = project.head.graph;
    const sizeFacts = (path: string) => {
      measured.add(path);
      return graph.sizeFacts(path);
    };
    const head = { ...project.head, graph: { ...graph, sizeFacts } };
    const subjects = Effect.fnUntraced(function* (scope: C.ChecklistPlan["scope"]) {
      const plan = yield* C.plan({ ...project, head }, scope);
      const id = plan.claims.find((claim) => claim.row === rule)?.subjects;
      return plan.sets.find((set) => set.id === id)?.members.map((member) => member.path);
    });
    expect(yield* subjects("changed")).toEqual(["a.ts"]);
    expect([...measured]).toEqual(["a.ts"]);
    expect(yield* subjects("all")).toEqual(["a.ts", "b.ts"]);
  },
);
