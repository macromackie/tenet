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

import { hashBytes, fingerprint } from "../../src/snapshot/index.ts";
const rule = "universal@1#function-ceiling";
import { standards } from "../../src/tools/index.ts";
const open = () => C.openProject({ root, base: null }, standards);
const decisions = ".contracts/decisions.yaml";
function body(n: number) {
  return "export function run(){\n" + " // debt\n".repeat(n - 2) + "}\n";
}
scenario(
  "only the authority workspace inherits the smaller seed and base measurement",
  function* () {
    git("init", "-q");
    write("tenet.toml", 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"');
    write(
      "app/.contracts/size/CONTRACT.md",
      '---\nid: api\nkind: package\nowner: team\ngoverns: ["*.ts"]\n---\n## Size {#size}\nStay small.',
    );
    write("app/a.ts", body(72));
    write("sibling/b.ts", body(72));
    const seed = commit();
    const from = yield* C.effectiveRequirement((yield* open()).head.policy, "api#size");
    const record =
      "decisions: []\nceiling_ratchet:\n  id: debt\n  owner: team\n  authority: api#size\n  from: " +
      from +
      "\n  seed: " +
      seed +
      "\n  rules: [" +
      rule +
      "]\n  reason: Reduce debt";
    write(decisions, record);
    write("app/a.ts", body(60));
    const later = commit();
    write("tenet.toml", 'version=1\n[pack]\nuse=["universal@2"]\n[policy]\nprofile="strict"');
    write("app/a.ts", body(61));
    write("app/new.ts", body(61));
    const result = yield* C.plan(yield* open(), "all");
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
      write(decisions, invalid);
      expect(yield* Effect.flip(open())).toBeInstanceOf(C.ContractDecisionError);
    }
    const preview = yield* C.adoptionPreview(yield* C.openPreview(root, standards));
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

scenario("equivalent scopes reuse the frozen path vector and subject objects", function* () {
  write("a.ts", "export const a = 1;");
  write("b.ts", "export const b = 2;");
  const { head } = yield* open();
  const paths = head.snapshot.glob("**/*");
  expect(paths).toBe(head.snapshot.glob("**/*"));
  expect(Object.isFrozen(paths)).toBe(true);
  const members = yield* C.pathsFor(head, head.policy, paths);
  expect(yield* C.pathsFor(head, head.policy, [...paths])).toBe(members);
  expect(Object.isFrozen(members)).toBe(true);
  expect(Object.isFrozen(members[0])).toBe(true);
  const subset = yield* C.pathsFor(head, head.policy, ["a.ts"]);
  expect(subset[0]).toBe(members[0]);
});
