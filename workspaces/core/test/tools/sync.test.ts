import { fixture, effectTest, write, committed, commit } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { existsSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { openPreview } from "../../src/contracts/index.ts";
import { planSync, applySync, standards, ToolSyncError } from "../../src/tools/index.ts";
import { config } from "./probe.ts";
const settings = '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}';
const preview = (root: string) => Effect.flatMap(openPreview(root, standards), (v) => planSync(v));
effectTest(
  "dry run and consecutive syncs preserve policy, native settings, and immutable plan",
  function* () {
    const root = yield* fixture({ "tsconfig.json": settings, "a.ts": "export const n=1" });
    const file = join(root, "tenet.toml");
    const plan = yield* preview(root);
    expect(Object.isFrozen(plan)).toBe(true);
    expect(plan.scopePreview.base).toBeNull();
    expect(plan.scopePreview.changes).toEqual([]);
    expect(plan.scopePreview.gaps.join()).toContain("base");
    expect(plan.selected.map((s) => s.id)).toEqual(["universal@1", "typescript@1"]);
    expect(existsSync(file)).toBe(false);
    expect(yield* applySync(root, plan)).toBe("updated");
    expect(plan.written).toBe(false);
    const again = yield* preview(root);
    expect(again.changed).toBe(false);
    expect(yield* applySync(root, again)).toBe("unchanged");
    expect(readFileSync(file, "utf8")).toBe(plan.after);
    expect(readFileSync(join(root, "tsconfig.json"), "utf8")).toBe(settings);
  },
);
effectTest("sync keeps independent upgrades, comments and explicit roles", function* () {
  const text =
    config("typescript@2", "universal@2") +
    'filenameRoles=["schemas"]\n# Keep this\n[roles]\ntest=["spec/**"]\n';
  const root = yield* fixture({
    "tenet.toml": text,
    "tsconfig.json": settings,
    "a.ts": "export {}",
  });
  const plan = yield* preview(root);
  expect(plan.after).toBe(text);
  expect(plan.health.languages[0]?.status).toBe("adopted");
  write(root, "pyproject.toml", '[project]\nname="tools"\nversion="1"');
  const expanded = yield* preview(root);
  expect(expanded.selected.map((s) => s.id)).toEqual(["typescript@2", "universal@2", "python@1"]);
  expect(expanded.after).toContain('filenameRoles=["schemas"]');
  expect(expanded.after).toContain('# Keep this\n[roles]\ntest=["spec/**"]');
  expect(yield* applySync(root, expanded)).toBe("updated");
  expect((yield* preview(root)).changed).toBe(false);
});
effectTest("conflicts and concurrent edits prevent adoption", function* () {
  const root = yield* fixture({ "a.ts": "export {}", "tsconfig.json": "{}" });
  const plan = yield* preview(root);
  expect(plan.blocking_conflicts.length).toBeGreaterThan(0);
  expect(yield* applySync(root, plan)).toBe("unchanged");
  expect(existsSync(join(root, "tenet.toml"))).toBe(false);
  write(root, "tsconfig.json", settings);
  const clear = yield* preview(root);
  write(root, "tenet.toml", config("universal@1"));
  expect(yield* Effect.flip(applySync(root, clear))).toBeInstanceOf(ToolSyncError);
  expect(readFileSync(join(root, "tenet.toml"), "utf8")).toBe(config("universal@1"));
});

const policyPath = ".contracts/mail/CONTRACT.md";
function mailPolicy(...patterns: string[]) {
  return [
    "---",
    "id: mail",
    "kind: machine",
    "owner: team",
    "governs: " + JSON.stringify(patterns),
    "---",
    "## Verify {#checks}",
    "Enforced by `mise run check-mail`.",
  ].join("\n");
}

effectTest(
  "preview isolates widening and narrowing from additions, deletions and moves",
  function* () {
    const original = config("universal@1");
    const root = yield* fixture({
      "tenet.toml": original,
      [policyPath]: mailPolicy("app/src/**"),
      "app/tsconfig.json": settings,
      "lib/tsconfig.json": settings,
      "app/package.json": '{"name":"app"}',
      "lib/package.json": '{"name":"lib"}',
      "lib/src/storage.ts": "export const version=1",
      "app/src/removed.ts": "export const flag=true",
      "app/src/old.ts": "export const keep=true",
      "app/src/private.ts": "export const secret=1",
    });
    const base = commit(root);
    renameSync(join(root, "app/src/old.ts"), join(root, "app/src/new.ts"));
    unlinkSync(join(root, "app/src/removed.ts"));
    write(root, "lib/src/added.ts", "export const added=1");
    write(root, "app/src/extra.ts", "export const extra=1");
    const policy = mailPolicy("*/src/**", "!app/src/private.ts");
    write(root, policyPath, policy);
    const plan = yield* preview(root);
    expect(plan.scopePreview).toEqual({
      base,
      gaps: [],
      changes: [
        {
          contract: "mail",
          before: 3,
          after: 4,
          widened: 1,
          narrowed: 1,
          addedFiles: 2,
          removedFiles: 1,
          examples: ["lib/src/storage.ts"],
          crossedWorkspaces: ["lib"],
        },
      ],
    });
    expect(plan.health.pressure.bindings).toMatchObject([
      { reason: "missing", target: "mise run check-mail" },
    ]);
    expect(plan.blocking_conflicts).toEqual([]);
    expect(readFileSync(join(root, policyPath), "utf8")).toBe(policy);
    expect(readFileSync(join(root, "tenet.toml"), "utf8")).toBe(original);
  },
);

effectTest(
  "an unreadable Git policy leaves a comparison gap without blocking a repaired preview",
  function* () {
    const root = yield* committed({
      [policyPath]: mailPolicy("!src/**"),
      "src/current.ts": "export {}",
    });
    write(root, policyPath, mailPolicy("src/**"));
    const plan = yield* preview(root);
    expect(plan.scopePreview.changes).toEqual([]);
    expect(plan.scopePreview.gaps.join()).toContain("Unreadable base policy");
    expect(plan.health.pressure.contractsPerFile.max).toBe(1);
  },
);
