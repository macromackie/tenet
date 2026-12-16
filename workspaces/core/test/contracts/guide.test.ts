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

import { existsSync } from "node:fs";
const policy =
  '---\nid: api\nkind: machine\nowner: team\ngoverns: ["src/**"]\nexample: {path: src/example.ts, export: example, shape: function}\n---\n## Implement {#api}\nUse the boundary.';
scenario(
  "hypothetical placement recalculates callers without writing and endorses verified examples only",
  function* () {
    write(
      "package.json",
      '{"name":"app","dependencies":{"public":"1"},"devDependencies":{"tests":"1"}}',
    );
    write(".contracts/api/CONTRACT.md", policy);
    write("src/example.ts", "export function example(){}");
    write("caller.ts", "import './src/new'");
    const view = yield* C.openPreview(root, []);
    const path = "src/new.ts";
    const bare = yield* C.placement(view, path, []);
    expect(bare.example).toBeNull();
    expect(bare.gaps.some((g) => g.includes("verified"))).toBe(true);
    const result = yield* C.placement(view, path, ["src/example.ts"]);
    expect(result).toMatchObject({
      hypothetical: true,
      owner: "app",
      allowed: ["public"],
      example: "src/example.ts",
      clauses: ["api#api"],
    });
    expect(result.footprint).toContain("caller.ts");
    expect(view.snapshot.file(path)).toBeNull();
    expect(existsSync(join(root, path))).toBe(false);
    expect(yield* Effect.flip(C.placement(view, "../escape.ts", []))).toBeInstanceOf(
      C.ContractValidationError,
    );
  },
);
scenario("legacy config is inspectable for migration but cannot grant coverage", function* () {
  write("tenet.toml", "[budget]\nusd=0\n[pack]\nuse=[]");
  write(".contracts/old/CONTRACT.md", "---\nname: Old\npaths: src/**\n---\n# Old\n## Rules\nKeep");
  const view = yield* C.openPreview(root, []);
  expect(C.health(view.policy, view.snapshot.glob("**/*")).legacy_config).toContain("budget");
  expect((yield* C.inspectLegacy(view)).contracts).toHaveLength(1);
  expect(view.policy.contracts).toEqual([]);
  expect(yield* Effect.flip(C.openProject({ root, base: null }, []))).toBeInstanceOf(
    C.ContractConfigError,
  );
});
scenario(
  "scope exclusions are order independent and conflicting roles fail discovery",
  function* () {
    for (const governs of [
      ["!test/**", "**"],
      ["**", "!test/**"],
    ]) {
      const matches = C.governed({ root: "app", governs });
      expect(matches("app/test/a.ts")).toBe(false);
      expect(matches("app/src/a.ts")).toBe(true);
    }
    write("src/a.ts", "export const a=1");
    write(
      "tenet.toml",
      'version=1\n[pack]\nuse=[]\n[policy]\nprofile="strict"\n[roles]\nproduction=["src/**"]\ntest=["**/*.ts"]',
    );
    expect(yield* Effect.flip(C.openPreview(root, []))).toBeInstanceOf(C.ContractConfigError);
  },
);

scenario("migration retains conflicting legacy scope declarations as an issue", function* () {
  const path = ".contracts/old/CONTRACT.md";
  write(path, "---\nname: Old\npaths: src/**\ngoverns: test/**\n---\n## Rules\nPreserve behavior.");
  const view = yield* C.openPreview(root, []);
  const result = yield* C.inspectLegacy(view);
  expect(result.issues.some((i) => i.path === path && i.message.includes("disagree"))).toBe(true);
  expect(view.policy.contracts).toHaveLength(0);
});
scenario("a mismatched export cannot become an endorsed example", function* () {
  write(".contracts/api/CONTRACT.md", policy);
  write("src/example.ts", "export function unrelated(){}");
  const view = yield* C.openPreview(root, []);
  const result = yield* C.placement(view, "src/new.ts", ["src/example.ts"]);
  expect(result.example).toBeNull();
  expect(result.gaps.some((g) => g.includes("verified"))).toBe(true);
});
