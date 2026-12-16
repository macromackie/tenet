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

import { hashBytes } from "../../src/snapshot/index.ts";
const parent = ".contracts/parent/CONTRACT.md";
const child = ".contracts/child/CONTRACT.md";
const header = '---\nid: parent\nkind: machine\nowner: team\ngoverns: ["src/**"]\n---\n';
const shared =
  "# Règles 😃\n## Rules\nRun both checks on unknown input.\n## Local adaptations\nWait 45 seconds.\n~~~\n## Example {#fake}\n~~~\n";
const body = "## Guard {#guard}\nReject invalid input.\n## End {#end}\nReturn status.\n";
const original = (header + shared + body).replaceAll("\n", "\r\n");
function passage(doc: C.Contract, span: C.Range) {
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
    function* () {
      setup();
      const old = yield* C.openProject({ root, base: null }, []);
      const before = old.head.policy;
      expect((yield* C.plan(old)).changes).toEqual([]);
      const prior = yield* C.effectiveRequirement(before, "parent#guard");
      const revised = original.replace(from, to);
      write(parent, revised);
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
  function* () {
    const code =
      "~~ts~~\n" + String.fromCharCode(96) + "Implements [x](bad)" + String.fromCharCode(96);
    const valid = yield* C.parseContract(parent, header + code + "\n" + body);
    expect(valid.clauses[0]?.parents).toEqual([]);
    for (const text of [shared, body + "## Missing\n", body + body, "## Rule {#Bad}\n" + body]) {
      expect(yield* Effect.flip(C.parseContract(parent, header + text))).toBeInstanceOf(
        C.ContractParseError,
      );
    }
    write(parent, new Uint8Array([0xff, 0xfe]));
    expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
      C.ContractParseError,
    );
  },
);
scenario(
  "a declared check binds policy-side transitive helpers, leaving prose and shared claims",
  function* () {
    git("init", "-q");
    write(
      parent,
      header.replace("kind:", "checks: {guard: [bun, check.ts]}\nkind:") +
        shared +
        "## Guard {#guard}\nVerify data.",
    );
    write("src/a.ts", "export const a=1");
    write("check.ts", "import './helper'");
    write("helper.ts", "import './nested'");
    write("nested.ts", "export const x=1");
    commit();
    write("nested.ts", "export const x=2");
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

function setup() {
  git("init", "-q");
  write("src/run.ts", "export const run=1");
  write(parent, original);
  write(
    child,
    header.replace("parent", "child") +
      "# Child\n## Rules\nImplements [Parent](../parent/CONTRACT.md#guard).\n" +
      body,
  );
  commit();
}

scenario("entry declarations are literal, workspace-relative and bound to authority", function* () {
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
    expect(yield* Effect.flip(C.parseContract(file, spec(entry)))).toBeInstanceOf(
      C.ContractParseError,
    );
  write("app/src/a.ts", "export const a=1");
  write("app/src/b.ts", "export const b=2");
  write(file, spec("{capabilities: [src], runtime: [src/a.ts]}"));
  const { policy } = yield* C.openPreview(root, []);
  expect(policy.contracts[0]?.entries).toEqual({
    capabilities: ["app/src"],
    runtime: ["app/src/a.ts"],
  });
  write(file, spec("{capabilities: [src], runtime: [src/b.ts]}"));
  const next = (yield* C.openPreview(root, [])).policy;
  expect(next.digest).not.toBe(policy.digest);
  expect(yield* C.effectiveRequirement(next, "parent#guard")).not.toBe(
    yield* C.effectiveRequirement(policy, "parent#guard"),
  );
  write(child, spec("{build: [app/src/b.ts]}").replace("id: parent", "id: child"));
  expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(C.ContractValidationError);
  write(file, spec("{external: [missing.ts]}"));
  expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(C.ContractValidationError);
});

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
  const contract = yield* C.parseContract(parent, header + lines.join("\r\n"));
  const claims = C.enforcementClaims(contract);
  expect(claims.map((c) => c.target)).toEqual([
    "mise run lint",
    "bun run check-types",
    "object-arguments",
    "named-options",
    "verify.ts",
  ]);
  expect(claims[2]).toMatchObject({ kind: "ast-grep", line: 18 });
});
