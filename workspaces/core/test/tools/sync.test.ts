import { expect } from "bun:test";
import { Effect } from "effect";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openPreview } from "../../src/contracts/index.ts";
import { planSync, applySync, standards, ToolSyncError } from "../../src/tools/index.ts";
import { fixture, scenario, write, config } from "./probe.ts";
const settings = '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}';
const preview = (root: string) => Effect.flatMap(openPreview(root, standards), (v) => planSync(v));
scenario(
  "dry run and consecutive syncs preserve policy, native settings, and immutable plan",
  function* () {
    const root = yield* fixture({ "tsconfig.json": settings, "a.ts": "export const n=1" });
    const file = join(root, "tenet.toml");
    const plan = yield* preview(root);
    expect(Object.isFrozen(plan)).toBe(true);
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
scenario("sync keeps independent upgrades, comments and explicit roles", function* () {
  const text = config("typescript@2", "universal@2") + '# Keep this\n[roles]\ntest=["spec/**"]\n';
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
  expect(expanded.after).toContain('# Keep this\n[roles]\ntest=["spec/**"]');
  expect(yield* applySync(root, expanded)).toBe("updated");
  expect((yield* preview(root)).changed).toBe(false);
});
scenario("conflicts and concurrent edits prevent adoption", function* () {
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
