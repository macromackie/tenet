import { ContractValidationError } from "../../src/contracts/policy/errors.ts";
import * as C from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { config } from "../tools/probe.ts";
import { scenario } from "../fixture.ts";
import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";

function proof(contract: string, path: string) {
  return { contract, path, claim: C.exampleClaimId("head/head", contract, path) };
}

const policy =
  '---\nid: api\nkind: machine\nowner: team\ngoverns: ["src/**"]\nexample: {path: src/example.ts, export: example, shape: function}\n---\n## Implement {#api}\nUse the boundary.';
scenario(
  "hypothetical placement recalculates callers without writing and endorses verified examples only",
  function* ({ root, write }) {
    yield* write(
      "package.json",
      '{"name":"app","dependencies":{"public":"1"},"devDependencies":{"tests":"1"}}',
    );
    yield* write(".contracts/api/CONTRACT.md", policy);
    yield* write("src/example.ts", "export function example(){}");
    yield* write("caller.ts", "import './src/new'");
    const view = yield* C.openPreview(root, []);
    const path = "src/new.ts";
    const bare = yield* C.placement(view, path, []);
    expect(bare.example).toBeNull();
    expect(bare.gaps.some((g) => g.includes("verified"))).toBe(true);
    const result = yield* C.placement(view, path, [proof("api", "src/example.ts")]);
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
      ContractValidationError,
    );
  },
);
scenario("a mismatched export cannot become an endorsed example", function* ({ root, write }) {
  yield* write(".contracts/api/CONTRACT.md", policy);
  yield* write("src/example.ts", "export function unrelated(){}");
  const view = yield* C.openPreview(root, []);
  const result = yield* C.placement(view, "src/new.ts", [proof("api", "src/example.ts")]);
  expect(result.example).toBeNull();
  expect(result.exampleWithheld[0]?.reasons.join()).toContain("public export");
  expect(result.gaps.some((g) => g.includes("verified"))).toBe(true);
});

scenario(
  "route syntax requires both the owning framework and its route root",
  function* ({ root, write }) {
    yield* write("apps/Web/package.json", '{"name":"next-site","dependencies":{"next":"1"}}');
    yield* write(
      "client/package.json",
      '{"name":"spa","dependencies":{"@tanstack/react-router":"1"}}',
    );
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
  },
);

scenario(
  "placement ranks local scopes without truncating clause or footprint evidence",
  function* ({ root, write }) {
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
      yield* write(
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
  function* ({ root, write }) {
    const object = "export function run({a,b}) {return a + b}";
    const positional = "export function run(a,b) {return a + b}";
    for (const name of ["new-thing.ts", "two.ts", "skip.test.ts", "skip.stories.tsx"])
      yield* write("src/" + name, object);
    yield* write("src/gen.ts", "// @generated\n" + object);
    const path = "src/NewThing.ts";
    const before = yield* C.placement(yield* C.openPreview(root, []), path, []);
    expect(before.conventions).toEqual([]);
    expect(before.suggestedName).toBeNull();
    expect(before.nameReason).toContain("already exists");
    yield* write("src/three.ts", positional);
    yield* write("src/four.ts", positional);
    yield* write("src/Five.ts", "export const run = (a,b) => a+b");
    const guide = yield* C.placement(yield* C.openPreview(root, []), path, []);
    expect(guide.conventions.map((c) => [c.topic, c.dominant, c.samples])).toEqual([
      ["filename", "kebab-case", 5],
      ["function", "function declarations", 5],
      ["inputs", null, 5],
    ]);
    expect(guide.conventions[2]?.styles).toHaveLength(2);
  },
);

scenario(
  "verified examples prefer a declared capability and then nearby files",
  function* ({ root, write }) {
    const paths = ["src/near.ts", "src/mail/sub/deep/example.ts", "src/mail/a.ts", "src/mail/b.ts"];
    for (const [index, path] of paths.entries()) {
      yield* write(path, "export function example(){}");
      yield* write(
        ".contracts/c" + index + "/CONTRACT.md",
        policy
          .replace("id: api", "id: c" + (index === 2 ? 4 : index))
          .replace("src/example.ts", path)
          .replace("owner:", "entries: {capabilities: [src/mail]}\nowner:"),
      );
    }
    const view = yield* C.openPreview(root, []);
    const proofs = paths.map((path, i) => proof("c" + (i === 2 ? 4 : i), path));
    const guide = yield* C.placement(view, "src/mail/new.ts", proofs);
    expect(guide.example).toBe("src/mail/a.ts");
    const other = yield* C.placement(view, "src/mail/new.ts", proofs.slice(0, 2));
    expect(other.example).toBe("src/mail/sub/deep/example.ts");
  },
);

scenario(
  "a shared path cannot transfer an endorsement between contract scopes",
  function* ({ root, write }) {
    yield* write(".contracts/api/CONTRACT.md", policy);
    yield* write("src/example.ts", "export function example(){}");
    const view = yield* C.openPreview(root, []);
    const path = "src/example.ts";
    const blocked = {
      contract: "api",
      path,
      reasons: ["Missing tsc coverage", "Missing Oxlint coverage"],
    };
    const guide = yield* C.placement(view, "src/new.ts", [proof("other", path), blocked]);
    expect(guide.example).toBeNull();
    expect(guide.exampleWithheld).toEqual([blocked]);
    expect((yield* C.placement(view, "other.ts", [])).exampleWithheld).toEqual([]);
  },
);

scenario(
  "207 positional signatures cannot overrule adopted named inputs",
  function* ({ root, write }) {
    yield* write("tenet.toml", config("typescript@2"));
    const path = "src/planning-handler.ts";
    const positional = Array.from({ length: 164 }, (...[, i]) => `function f${i}(a,b) {}`);
    const contextual = Array.from(
      { length: 43 },
      (...[, i]) => `function read${i}(ctx: Context, id) {}`,
    );
    yield* write("src/domain.ts", positional.join("\n"));
    yield* write("src/context.ts", contextual.join("\n"));
    yield* write("src/Old.ts", "export const run = ({ id, job }) => job(id)");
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
  },
);

scenario(
  "a verified handler beats a nearer store without bypassing proof",
  function* ({ root, write }) {
    const proofs = [];
    for (const [role, path] of Object.entries({
      store: "src/near.ts",
      handler: "src/work/ops.ts",
    })) {
      yield* write(path, "export function example() {}");
      yield* write(
        ".contracts/" + role + "/CONTRACT.md",
        policy
          .replace("id: api", "id: " + role)
          .replace("src/example.ts", path)
          .replace("shape: function", "shape: function, role: " + role),
      );
      proofs.push(proof(role, path));
    }
    const view = yield* C.openPreview(root, []);
    const target = "src/new-handler.ts";
    const guide = yield* C.placement(view, target, proofs);
    expect(guide.architecturalRole).toEqual({ role: "handler", basis: "path" });
    expect(guide.example).toBe("src/work/ops.ts");
    expect(guide.exampleRole).toEqual({ role: "handler", basis: "declared" });
    expect(guide.exampleWithheld.map((e) => e.path)).toEqual(["src/near.ts"]);
    expect((yield* C.placement(view, target, proofs.slice(0, 1))).example).toBeNull();
  },
);

scenario("planning ranks ahead of defaults within its scope", function* ({ root, write }) {
  const path = "apps/platform/src/domain/planning-handler.ts";
  const scope = policy.replace(/governs:.*\nexample:.*/u, 'governs: ["**/*"]');
  for (let i = 0; i < 30; i++)
    yield* write(".contracts/c" + i + "/CONTRACT.md", scope.replace("id: api", "id: default-" + i));
  const planning =
    scope.replace("id: api", "id: apps.platform.work-tracking") +
    "\n## Use the planning catalog {#planning-catalog}\nCheck permissions.";
  yield* write("apps/platform/.contracts/planning/CONTRACT.md", planning);
  yield* write(
    ".contracts/excluded/CONTRACT.md",
    planning
      .replace("apps.platform.work-tracking", "planning-handler")
      .replace('"**/*"', '"**/*", "!' + path + '"'),
  );
  const guide = yield* C.placement(yield* C.openPreview(root, []), path, []);
  expect(guide.localContracts).toEqual(["apps.platform.work-tracking"]);
  expect(guide.defaultContracts).toHaveLength(30);
  expect(guide.clauses[0]).toBe("apps.platform.work-tracking#planning-catalog");
  expect(guide.clauses).toHaveLength(32);
});
