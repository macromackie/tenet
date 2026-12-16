import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { config } from "../tools/probe.ts";
import { test, expect, afterEach, beforeEach } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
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
    const result = yield* C.placement(view, path, [
      { contract: "api", path: "src/example.ts", reasons: [] },
    ]);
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
  const result = yield* C.placement(view, "src/new.ts", [
    { contract: "api", path: "src/example.ts", reasons: [] },
  ]);
  expect(result.example).toBeNull();
  expect(result.exampleWithheld[0]?.reasons.join()).toContain("public export");
  expect(result.gaps.some((g) => g.includes("verified"))).toBe(true);
});

scenario("route syntax requires both the owning framework and its route root", function* () {
  write("apps/Web/package.json", '{"name":"next-site","dependencies":{"next":"1"}}');
  write("client/package.json", '{"name":"spa","dependencies":{"@tanstack/react-router":"1"}}');
  const view = yield* C.openPreview(root, []);
  const evaluate = Effect.fnUntraced(function* (path: string) {
    const owner = (yield* view.graph.owner(path)).value;
    return C.evaluateName({ path, owner, role: "production" });
  });
  for (const path of [
    "apps/Web/app/(group)/[id]/page.tsx",
    "apps/Web/src/app/@slot/[[...slug]]/page.tsx",
    "apps/Web/pages/_app.tsx",
    "apps/Web/src/pages/_document.tsx",
    "client/src/routes/__root.tsx",
    "client/routes/_app.tsx",
    "client/src/routes/_app.posts.$postId.tsx",
    "src/unsafe_/run.ts",
    "src/__tests__/parse.spec.ts",
    "src/api.d.ts",
    "src/build.config.ts",
  ])
    expect((yield* evaluate(path)).conforms, path).toBeTrue();
  for (const path of [
    "apps/Web/src/_app.tsx",
    "apps/Web/app/_document.tsx",
    "apps/Web/src/routes/__root.tsx",
    "client/src/features/routes/_app.tsx",
    "client/src/routes/BadName.tsx",
    "routes/_app.tsx",
    "src/app/(group)/page.tsx",
    "src/BadDir/good.ts",
  ])
    expect((yield* evaluate(path)).conforms, path).toBeFalse();
  expect((yield* evaluate("src/HTTPServer New_Thing.stories.tsx")).suggestion).toBe(
    "http-server-new-thing.stories.tsx",
  );
  expect((yield* evaluate("README.md")).conforms).toBeNull();
});

scenario(
  "placement ranks local scopes without truncating clause or footprint evidence",
  function* () {
    const scopes = {
      all: ["**"],
      files: ["**/*"],
      language: ["**/*.ts"],
      excluded: ["**", "!src/work/NewThing.ts"],
      exact: ["src/work/NewThing.ts"],
      a: ["src/**"],
      b: ["src/**"],
      c: ["src/**"],
      d: ["src/**"],
      local: ["**", "src/work/*.ts"],
      deeper: ["src/work/**/*.ts"],
    };
    for (const [id, governs] of Object.entries(scopes)) {
      write(
        ".contracts/" + id + "/CONTRACT.md",
        policy
          .replace("id: api", "id: " + id)
          .replace(/governs:.*\nexample:.*/u, "governs: " + JSON.stringify(governs)),
      );
    }
    const view = yield* C.openPreview(root, []);
    const guide = yield* C.placement(view, "src/work/NewThing.ts", []);
    expect(guide.localContracts).toEqual(["exact", "local", "deeper", "a", "b"]);
    expect(guide.defaultContracts).toEqual(["all", "files", "language"]);
    expect(guide.clauses).toHaveLength(10);
    expect(guide.footprint).toHaveLength(10);
    expect(guide.suggestedName).toBe("new-thing.ts");
  },
);

scenario(
  "sibling observations require production samples and distinguish mixed inputs",
  function* () {
    const object = "export function run({a,b}) {return a + b}";
    const positional = "export function run(a,b) {return a + b}";
    for (const name of ["new-thing.ts", "two.ts", "skip.test.ts", "skip.stories.tsx"])
      write("src/" + name, object);
    write("src/gen.ts", "// @generated\n" + object);
    const path = "src/NewThing.ts";
    const before = yield* C.placement(yield* C.openPreview(root, []), path, []);
    expect(before.conventions).toEqual([]);
    expect(before.suggestedName).toBeNull();
    expect(before.nameReason).toContain("already exists");
    write("src/three.ts", positional);
    write("src/four.ts", positional);
    write("src/Five.ts", "export const run = (a,b) => a+b");
    const guide = yield* C.placement(yield* C.openPreview(root, []), path, []);
    expect(guide.conventions.map((c) => [c.topic, c.dominant, c.samples])).toEqual([
      ["filename", "kebab-case", 5],
      ["function", "function declarations", 5],
      ["inputs", null, 5],
    ]);
    expect(guide.conventions[2]?.styles).toHaveLength(2);
  },
);

scenario("verified examples prefer a declared capability and then nearby files", function* () {
  const paths = ["src/near.ts", "src/mail/sub/deep/example.ts", "src/mail/a.ts", "src/mail/b.ts"];
  for (const [index, path] of paths.entries()) {
    write(path, "export function example(){}");
    write(
      ".contracts/c" + index + "/CONTRACT.md",
      policy
        .replace("id: api", "id: c" + (index === 2 ? 4 : index))
        .replace("src/example.ts", path)
        .replace("owner:", "entries: {capabilities: [src/mail]}\nowner:"),
    );
  }
  const view = yield* C.openPreview(root, []);
  const proofs = paths.map((path, i) => ({ path, contract: "c" + (i === 2 ? 4 : i), reasons: [] }));
  const guide = yield* C.placement(view, "src/mail/new.ts", proofs);
  expect(guide.example).toBe("src/mail/a.ts");
  const other = yield* C.placement(view, "src/mail/new.ts", proofs.slice(0, 2));
  expect(other.example).toBe("src/mail/sub/deep/example.ts");
});

scenario("a shared path cannot transfer an endorsement between contract scopes", function* () {
  write(".contracts/api/CONTRACT.md", policy);
  write("src/example.ts", "export function example(){}");
  const view = yield* C.openPreview(root, []);
  const path = "src/example.ts";
  const blocked = {
    contract: "api",
    path,
    reasons: ["Missing tsc coverage", "Missing Oxlint coverage"],
  };
  const guide = yield* C.placement(view, "src/new.ts", [
    { contract: "other", path, reasons: [] },
    blocked,
  ]);
  expect(guide.example).toBeNull();
  expect(guide.exampleWithheld).toEqual([blocked]);
  expect((yield* C.placement(view, "other.ts", [])).exampleWithheld).toEqual([]);
});

scenario("207 positional signatures cannot overrule adopted named inputs", function* () {
  write("tenet.toml", config("typescript@2"));
  const path = "src/planning-handler.ts";
  const positional = Array.from({ length: 164 }, (...[, i]) => `function f${i}(a,b) {}`);
  const contextual = Array.from(
    { length: 43 },
    (...[, i]) => `function read${i}(ctx: Context, id) {}`,
  );
  write("src/domain.ts", positional.join("\n"));
  write("src/context.ts", contextual.join("\n"));
  write("src/Old.ts", "export const run = ({ id, job }) => job(id)");
  const view = yield* C.openPreview(root, standards);
  const guide = yield* C.placement(view, path, []);
  expect(guide.conventions.find((c) => c.topic === "inputs")).toMatchObject({
    dominant: "positional inputs",
    samples: 208,
    styles: [
      { style: "positional inputs", count: 207 },
      { style: "object inputs", count: 1 },
    ],
  });
  expect(guide.recommendations.find((r) => r.topic === "inputs")).toMatchObject({
    rule: "typescript@2#named-arguments",
    conflicting: 164,
    eligible: 165,
  });
  expect((yield* C.placement(view, "test/example.ts", [])).recommendations).toEqual([]);
  const empty = yield* C.placement(view, "empty/new.ts", []);
  expect(empty.recommendations.map((r) => r.eligible)).toEqual([0, 0, 0, 0]);
});

scenario("a verified handler beats a nearer store without bypassing proof", function* () {
  const proofs = [];
  for (const [role, path] of Object.entries({ store: "src/near.ts", handler: "src/work/ops.ts" })) {
    write(path, "export function example() {}");
    write(
      ".contracts/" + role + "/CONTRACT.md",
      policy
        .replace("id: api", "id: " + role)
        .replace("src/example.ts", path)
        .replace("shape: function", "shape: function, role: " + role),
    );
    proofs.push({ contract: role, path, reasons: [] });
  }
  const view = yield* C.openPreview(root, []);
  const target = "src/new-handler.ts";
  const guide = yield* C.placement(view, target, proofs);
  expect(guide.architecturalRole).toEqual({ role: "handler", basis: "path" });
  expect(guide.example).toBe("src/work/ops.ts");
  expect(guide.exampleRole).toEqual({ role: "handler", basis: "declared" });
  expect(guide.exampleWithheld.map((e) => e.path)).toEqual(["src/near.ts"]);
  expect((yield* C.placement(view, target, proofs.slice(0, 1))).example).toBeNull();
});
