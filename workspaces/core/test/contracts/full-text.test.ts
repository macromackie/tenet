import { gitScenario, scenario, type Repository } from "../fixture.ts";
import { Contract, Range } from "../../src/contracts/policy/policy-schema.ts";
import { ContractParseError, ContractValidationError } from "../../src/contracts/policy/errors.ts";
import { parseContract } from "../../src/contracts/policy/markdown.ts";
import { enforcementClaims } from "../../src/contracts/policy/enforcement.ts";
import { effectiveRequirement } from "../../src/contracts/policy/requirements.ts";
import * as C from "../../src/contracts/index.ts";
import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { hashBytes } from "../../src/snapshot/index.ts";
const parent = ".contracts/parent/CONTRACT.md";
const child = ".contracts/child/CONTRACT.md";
const header = '---\nid: parent\nkind: machine\nowner: team\ngoverns: ["src/**"]\n---\n';
const shared =
  "# Règles 😃\n## Rules\nRun both checks on unknown input.\n## Local adaptations\nWait 45 seconds.\n~~~\n## Example {#fake}\n~~~\n";
const body = "## Guard {#guard}\nReject invalid input.\n## End {#end}\nReturn status.\n";
const original = (header + shared + body).replaceAll("\n", "\r\n");
function passage(doc: Contract, span: Range) {
  const bytes = new TextEncoder().encode(doc.source);
  return new TextDecoder().decode(bytes.slice(span.startByte, span.endByte));
}
const edits: [string, string, string][] = [
  ["Rules", "both", "neither"],
  ["Local adaptations", "45", "450"],
];
for (const [label, from, to] of edits) {
  scenario(
    "a pre-anchor " + label + " edit invalidates every anchor, projection and prior binding",
    function* (repo) {
      const { root, write } = repo;
      yield* setup(repo);
      const old = yield* C.openProject({ root, base: null }, []);
      const before = old.head.policy;
      expect((yield* C.plan(old)).changes).toEqual([]);
      const prior = yield* effectiveRequirement(before, "parent#guard");
      const revised = original.replace(from, to);
      yield* write(parent, revised);
      const project = yield* C.openProject({ root, base: null }, []);
      const after = project.head.policy;
      expect(before.digest).not.toBe(after.digest);
      const doc = after.contracts.find((c) => c.id === "parent");
      if (!doc) return yield* Effect.die("Missing parent");
      expect(doc.sourceHash).toBe(hashBytes(new TextEncoder().encode(revised)));
      expect(doc.source).toBe(revised);
      expect(doc.shared.map((s) => passage(doc, s)).join("")).toContain(to);
      expect(doc.clauses.map((c) => c.text)).toEqual(
        before.contracts.find((c) => c.id === "parent")?.clauses.map((c) => c.text) ?? [],
      );
      expect(doc.clauses.map((c) => passage(doc, c.range)).join("")).toBe(
        body.replaceAll("\n", "\r\n"),
      );
      expect(doc.sections.find((s) => s.kind === "title")?.range.startLine).toBe(7);
      expect(after.contracts[0]?.sections.some((s) => s.kind === "reference")).toBe(true);
      const plan = yield* C.plan(project);
      expect(plan.changes.map((c) => c.clause)).toEqual([
        "child#end",
        "child#guard",
        "parent#end",
        "parent#guard",
      ]);
      expect(plan.changes.find((c) => c.clause === "parent#guard")?.baseRequirement).toBe(prior);
      for (const c of plan.changes) {
        expect(c.headRequirement).not.toBe(c.baseRequirement);
        expect(c.decision).toBeNull();
      }
      expect(
        plan.claims.some(
          (c) => c.clause === "parent" && c.scope === "shared" && c.disposition === "review",
        ),
      ).toBe(true);
    },
  );
}
scenario(
  "fences, inline escapes, malformed anchors and invalid UTF-8 cannot fabricate clauses",
  function* ({ root, write }) {
    const code =
      "~~ts~~\n" + String.fromCharCode(96) + "Implements [x](bad)" + String.fromCharCode(96);
    const valid = yield* parseContract(parent, header + code + "\n" + body);
    expect(valid.clauses[0]?.parents).toEqual([]);
    for (const text of [shared, body + "## Missing\n", body + body, "## Rule {#Bad}\n" + body]) {
      expect(yield* Effect.flip(parseContract(parent, header + text))).toBeInstanceOf(
        ContractParseError,
      );
    }
    yield* write(parent, new Uint8Array([0xff, 0xfe]));
    expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
      ContractParseError,
    );
  },
);
gitScenario(
  "a declared check binds policy-side transitive helpers, leaving prose and shared claims",
  function* ({ root, write, commit }) {
    yield* write(
      parent,
      header.replace("kind:", "checks: {guard: [bun, check.ts]}\nkind:") +
        shared +
        "## Guard {#guard}\nVerify data.",
    );
    yield* write("src/a.ts", "export const a=1");
    yield* write("check.ts", "import './helper'");
    yield* write("helper.ts", "import './nested'");
    yield* write("nested.ts", "export const x=1");
    yield* commit();
    yield* write("nested.ts", "export const x=2");
    const plan = yield* C.plan(yield* C.openProject({ root, base: null }, []));
    const claims = plan.claims.filter((c) => c.cell === "head/head");
    expect(claims.find((c) => c.scope === "declared")?.binding).toMatchObject({
      files: ["check.ts", "helper.ts", "nested.ts"],
    });
    expect(claims.filter((c) => c.binding.kind === "semantic").map((c) => c.scope)).toContain(
      "shared",
    );
    expect(plan.changes[0]?.obsoleteChecks).toEqual(["parent#guard"]);
    rmSync(join(root, "nested.ts"));
    expect((yield* Effect.flip(C.openProject({ root, base: null }, []))).message).toContain(
      "checker dependencies",
    );
  },
);

const setup = Effect.fnUntraced(function* ({ git, write, commit }: Repository) {
  yield* git("init", "-q");
  yield* write("src/run.ts", "export const run=1");
  yield* write(parent, original);
  yield* write(
    child,
    header.replace("parent", "child") +
      "# Child\n## Rules\nImplements [Parent](../parent/CONTRACT.md#guard).\n" +
      body,
  );
  yield* commit();
});

scenario(
  "entry declarations are literal, workspace-relative and bound to authority",
  function* ({ root, write }) {
    const file = "app/" + parent;
    const spec = (entries: string) =>
      header.replace("owner:", "entries: " + entries + "\nowner:") + body;
    for (const entry of [
      '{runtime: ["../escape.ts"]}',
      '{runtime: ["src/*.ts"]}',
      "{runtime: [42]}",
      "{other: []}",
      '{runtime: ["src/a.ts"], build: ["./src/a.ts"]}',
    ])
      expect(yield* Effect.flip(parseContract(file, spec(entry)))).toBeInstanceOf(
        ContractParseError,
      );
    yield* write("app/src/a.ts", "export const a=1");
    yield* write("app/src/b.ts", "export const b=2");
    yield* write(file, spec("{capabilities: [src], runtime: [src/a.ts]}"));
    const { policy } = yield* C.openPreview(root, []);
    expect(policy.contracts[0]?.entries).toEqual({
      capabilities: ["app/src"],
      runtime: ["app/src/a.ts"],
    });
    yield* write(file, spec("{capabilities: [src], runtime: [src/b.ts]}"));
    const next = (yield* C.openPreview(root, [])).policy;
    expect(next.digest).not.toBe(policy.digest);
    expect(yield* effectiveRequirement(next, "parent#guard")).not.toBe(
      yield* effectiveRequirement(policy, "parent#guard"),
    );
    yield* write(child, spec("{build: [app/src/b.ts]}").replace("id: parent", "id: child"));
    expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(ContractValidationError);
    yield* write(file, spec("{external: [missing.ts]}"));
    expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(ContractValidationError);
  },
);

scenario("only affirmative enforcement in live prose supplies claims", function* () {
  const lines = [
    "## Rules",
    "Enforced by `mise run lint`.",
    "~~~md",
    "Checked by `sample`.",
    "~~~",
    "## Local adaptations",
    "Checked by `bun run check-types`.",
    "Not enforced by `never`.",
    "Previously enforced by `old`.",
    "Retired ast-grep `gone` flags violations.",
    "## Signatures {#inputs}",
    "ast-grep `object-arguments` rejects signatures that do not use named inputs.",
    "- ast-grep `named-options` (TD-01): enforced",
    "- ast-grep `advice` (TD-02): review-only",
    "Review decides this rule.",
    "### Examples",
    "Checked by `example`.",
    "### History",
    "Enforced by `before`.",
    "## Validate {#verify}",
    "Checked by `verify.ts`.",
  ];
  const contract = yield* parseContract(parent, header + lines.join("\r\n"));
  const claims = enforcementClaims(contract);
  expect(claims.map((c) => c.target)).toEqual([
    "mise run lint",
    "bun run check-types",
    "object-arguments",
    "named-options",
    "verify.ts",
  ]);
  expect(claims[2]).toMatchObject({ kind: "ast-grep", line: 18 });
});

gitScenario(
  "clause scopes intersect workspace ownership and preserve claim IDs, deletions and scope losses",
  function* ({ root, write, commit }) {
    const file = "pkg/" + parent;
    const doc = header.replace('["src/**"]', '["!src/skip.ts", "src/**"]') + body;
    const scoped = doc.replace(
      "kind:",
      'scopes: {guard: ["**/*", "!src/b.ts"], end: ["src/b.ts"]}\nkind:',
    );
    yield* write(file, doc);
    for (const name of ["src/a.ts", "src/b.ts", "src/skip.ts", "outside.ts"])
      yield* write("pkg/" + name, "export const n = 1;");
    yield* commit();
    const plan = Effect.fnUntraced(function* () {
      return yield* C.plan(yield* C.openProject({ root, base: null }, []));
    });
    yield* write(file, scoped);
    const transition = yield* plan();
    const change = (id: string) => transition.changes.find((c) => c.clause === "parent#" + id);
    expect(change("guard")?.lostSubjects).toEqual(["pkg/src/b.ts"]);
    expect(change("end")?.lostSubjects).toEqual(["pkg/src/a.ts"]);
    yield* commit();
    yield* write("pkg/src/a.ts", "export const n = 2;");
    const result = yield* plan();
    expect(result.claims).toHaveLength(2);
    for (const claim of result.claims) {
      const first = claim.clause === "parent#guard";
      expect(transition.claims.some((c) => c.id === claim.id)).toBe(true);
      expect(result.paths.find((p) => p.id === claim.governed)?.paths).toEqual([
        first ? "pkg/src/a.ts" : "pkg/src/b.ts",
      ]);
      expect(claim.disposition).toBe(first ? "review" : "unaffected");
    }
    yield* commit();
    rmSync(join(root, "pkg/src/b.ts"));
    const deleted = yield* plan();
    expect(deleted.claims.filter((c) => c.disposition === "review").map((c) => c.clause)).toEqual([
      "parent#end",
    ]);
  },
);

scenario(
  "discovery rejects unknown scope anchors and malformed glob lists",
  function* ({ root, write }) {
    for (const scopes of [
      'missing: ["src/**"]',
      'guard: ["../escape"]',
      'guard: ["!src/**"]',
      'guard: ["src/[bad"]',
      'guard: ["src/{bad"]',
      'guard: ["src/{}"]',
      "guard: []",
    ]) {
      yield* write(parent, header.replace("kind:", "scopes: {" + scopes + "}\nkind:") + body);
      expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
        ContractParseError,
      );
    }
  },
);
