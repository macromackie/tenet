import { ToolReadError } from "../../src/tools/index.ts";
import { expect, test } from "bun:test";
import { Effect } from "effect";
import {
  config,
  fake,
  fixture,
  inventory,
  memory,
  open,
  output,
  scenario,
  target,
} from "./probe.ts";
import { nativeOutput } from "../../src/tools/native.ts";
import type { Subject, Tool } from "../../src/contracts/index.ts";

const files = {
  "tenet.toml": config("typescript@1", "python@1", "rust@1"),
  "tsconfig.json": "{}",
  "a.ts": "export {}",
  "a.py": "x=1",
  "pyproject.toml": '[project]\nname="app"\nversion="1"',
  "Cargo.toml": '[workspace]\nmembers=["a","b"]\n[workspace.package]\nedition="2021"',
  "a/Cargo.toml": '[package]\nname="a"\nversion="0.1.0"\nedition.workspace=true',
  "b/Cargo.toml": '[package]\nname="b"\nversion="0.1.0"\nedition="2018"',
  "a/src/lib.rs": "pub fn a() {}",
  "b/src/lib.rs": "pub fn b() {}",
};
function cargo() {
  const artifacts = ["a", "b"].map((p) =>
    JSON.stringify({
      reason: "compiler-artifact",
      package_id: "path+file:///private/repo/" + p + "#0.1.0",
    }),
  );
  return artifacts.join("\n") + '\n{"reason":"build-finished","success":true}\n';
}
const commands: Record<Tool, string> = {
  tsc: "tsc --noEmit --pretty false --project tsconfig.json",
  oxfmt: "oxfmt --list-different",
  oxlint: "oxlint --format json --deny-warnings",
  ruff: "ruff check --output-format json --no-fix",
  ty: "ty check --output-format concise",
  cargo: "cargo check --workspace --all-targets --frozen --message-format=json",
  clippy: "cargo clippy --workspace --all-targets --frozen --message-format=json -- -D warnings",
  rustfmt: "rustfmt --check --files-with-diff",
};
const tools: Tool[] = ["tsc", "oxfmt", "oxlint", "ruff", "ty", "cargo", "clippy", "rustfmt"];
scenario(
  "all eight adapters use check-only commands and workspace selection with inherited editions",
  function* () {
    const view = yield* inventory(yield* fixture(files));
    const calls: string[] = [];
    const sandbox = fake(({ argv }) => {
      calls.push(argv.join(" "));
      const results = new Map([
        ["cargo", cargo()],
        ["ty", "All checks passed!"],
        ["ruff", "[]"],
        ["oxlint", '{"diagnostics":[],"number_of_files":1}'],
      ]);
      return Effect.succeed(output(results.get(argv[0])));
    });
    const probes = yield* open(view, sandbox);
    for (const tool of tools) {
      const list = probes.menu.targets.filter((t) => t.tool === tool);
      expect(list, tool).toHaveLength(tool === "rustfmt" ? 2 : 1);
      for (const t of list) {
        const { receipt } = yield* probes.await(t.id);
        expect(receipt.result, JSON.stringify(receipt.gaps)).toBe("pass");
        expect(receipt.covered).toEqual(t.targets);
      }
      expect(
        calls.some((c) => c.startsWith(commands[tool])),
        tool,
      ).toBe(true);
    }
    expect(calls.filter((c) => c.startsWith("cargo "))).toHaveLength(2);
    expect(calls.join()).toContain("--edition 2021");
    expect(calls.join()).toContain("--edition 2018");
  },
);
scenario(
  "Cargo diagnostic ownership follows package IDs and incomplete crates remain open",
  function* () {
    const view = yield* inventory(yield* fixture(files));
    const record = {
      reason: "compiler-message",
      package_id: "path+file:///private/repo/b#0.1.0",
      message: {
        level: "error",
        message: "invalid",
        spans: [{ file_name: "src/lib.rs", line_start: 1, column_start: 1 }],
      },
    };
    const p = yield* open(
      view,
      fake(() => Effect.succeed(output(JSON.stringify(record), 101))),
    );
    const r = (yield* p.await(target(p, "cargo"))).receipt;
    expect(r.diagnostics.map((d) => d.subject)).toEqual(["b"]);
    expect(r.diagnostics[0]?.location?.path).toBe("b/src/lib.rs");
    expect(r.gaps.length).toBeGreaterThan(0);
    expect(r.result).toBe("fail");
  },
);
scenario("all adapters leave malformed and unattributed results open", function* () {
  const { project } = yield* inventory(yield* fixture(files));
  const member: Subject = {
    id: ".",
    role: "package",
    path: null,
    target: ".",
    ratchet: null,
    gap: null,
    symbol: null,
  };
  const inv = {
    snapshot: project.head.snapshot,
    files: ["a.ts"],
    cwd: ".",
    argv: ["tsc"] satisfies [string],
    count: 1,
    checker: null,
  };
  for (const tool of tools) {
    const invalid = nativeOutput(tool, inv, [member], { code: 0, stdout: "broken", stderr: "" });
    expect(invalid.gaps.length, tool).toBeGreaterThan(0);
  }
  const unknown = nativeOutput("tsc", inv, [member], {
    code: 2,
    stdout: "missing.ts(1,1): error TS1000: invalid",
    stderr: "",
  });
  expect(unknown.diagnostics).toHaveLength(0);
  expect(unknown.gaps.length).toBeGreaterThan(0);
});
test.each([126, 127])("launch error %i cannot masquerade as a tool finding", async (code) => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const view = yield* inventory(yield* fixture(files));
        const p = yield* open(
          view,
          fake(() => Effect.succeed(output("a.ts(1,1): error TS1000: invalid", code))),
        );
        const { receipt } = yield* p.await(target(p, "tsc"));
        expect(receipt.result).toBe("gap");
        expect(receipt.diagnostics).toHaveLength(0);
      }),
    ),
  );
});

scenario(
  "34 behavior reviews reference one compiler finding only within their governed package",
  function* () {
    const clauses = Array.from(
      { length: 34 },
      (...[, i]) => "## Behavior " + i + " {#behavior-" + i + "}\nThe exported API is stable.\n",
    );
    const view = yield* inventory(
      yield* fixture({
        "tenet.toml": config("typescript@1"),
        "api/.contracts/api/CONTRACT.md":
          '---\nid: api\nkind: function\nowner: team\ngoverns: ["src/**"]\n---\n' +
          clauses.join("\n"),
        "api/tsconfig.json": "{}",
        "api/src/a.ts": "export const a=1",
        "lib/tsconfig.json": "{}",
        "lib/b.ts": "export {}",
      }),
    );
    let calls = 0;
    const p = yield* open(
      view,
      fake(({ cwd }) => {
        calls++;
        expect(cwd).toBe("api");
        return Effect.succeed(output("src/a.ts(1,1): error TS2322: Invalid type.\n", 2));
      }),
    );
    const reviews = view.plan.claims.filter((c) => c.scope === "behavior");
    expect(reviews).toHaveLength(34);
    const compilers = p.menu.targets.filter((t) => t.tool === "tsc");
    expect(compilers).toHaveLength(2);
    const links = p.menu.consumers.filter(
      (c) => reviews.some((r) => r.id === c.claim) && compilers.some((t) => t.id === c.target),
    );
    expect(links).toHaveLength(34);
    expect(links.every((c) => c.use === "context")).toBe(true);
    const results = yield* Effect.forEach(links, (c) => p.await(c.target), {
      concurrency: "unbounded",
    });
    expect(new Set(results.map((r) => r.object)).size).toBe(1);
    expect(results[0]?.receipt.diagnostics).toHaveLength(1);
    expect(calls).toBe(1);
  },
);
scenario(
  "a failed artifact write settles every waiter and cannot leave a running probe",
  function* () {
    const view = yield* inventory(yield* fixture(files));
    const failure = new ToolReadError({ message: "Store unavailable" });
    const store = { ...memory().store, put: () => Effect.fail(failure) };
    const p = yield* open(
      view,
      fake(() => Effect.succeed(output())),
      store,
    );
    const id = target(p, "tsc");
    for (const read of [p.await(id), p.peek(id), p.start(id), p.drain()])
      expect(yield* Effect.flip(read)).toBe(failure);
  },
);

scenario(
  "Oxlint counts only authored files and names config matches without granting coverage",
  function* () {
    const view = yield* inventory(
      yield* fixture({
        "tenet.toml": config("typescript@1"),
        "app/.oxlintrc.jsonc":
          '{"ignorePatterns":["licenses/*.js", "**/*.stories.tsx", "!licenses/keep.js"],}',
        "app/licenses/a.js": "export {}",
        "app/licenses/keep.js": "export {}",
        "app/src/b.stories.tsx": "export {}",
        "app/src/main.ts": "export {}",
      }),
    );
    const cache = memory();
    const probes = yield* open(
      view,
      fake(() => Effect.succeed(output('{"diagnostics":[],"number_of_files":2}'))),
      cache.store,
    );
    const { receipt } = yield* probes.await(target(probes, "oxlint"));
    expect(receipt.result).toBe("gap");
    expect(cache.index.size).toBe(0);
    const reason = receipt.gaps.join();
    expect(reason).toContain("2 of 4");
    expect(reason).toContain("app/licenses/a.js");
    expect(reason).toContain("app/src/b.stories.tsx");
    expect(reason).toContain("licenses/*.js");
    expect(reason).not.toContain("keep.js");
    const fewer = yield* open(
      view,
      fake(() => Effect.succeed(output('{"diagnostics":[],"number_of_files":1}'))),
      cache.store,
    );
    const mismatch = yield* fewer.await(target(fewer, "oxlint"));
    expect(mismatch.receipt.gaps.join()).toContain("3 skipped");
    expect(mismatch.receipt.covered).toEqual([]);
  },
);

scenario(
  "formatter guidance selects the reported file under its own root and config",
  function* () {
    const view = yield* inventory(
      yield* fixture({
        "tenet.toml": config("typescript@1"),
        ".oxfmtrc.json": "{}",
        "index.ts": "export {}",
        "app/.oxfmtrc.jsonc": "{}",
        "app/src/main.ts": "export {}",
        "app/note.md": "abc",
      }),
    );
    const probes = yield* open(
      view,
      fake(({ cwd }) => Effect.succeed(output(cwd === "." ? "index.ts" : "note.md", 1))),
    );
    const targets = probes.menu.targets.filter((t) => t.tool === "oxfmt");
    expect(targets).toHaveLength(2);
    for (const item of targets) {
      const { receipt } = yield* probes.await(item.id);
      const finding = receipt.diagnostics[0];
      const workspace = finding?.location?.path === "app/note.md";
      const root = workspace ? "app" : ".";
      const args = workspace ? ".oxfmtrc.jsonc ./note.md" : ".oxfmtrc.json ./index.ts";
      expect(finding?.guidance).toContain("root " + root);
      expect(finding?.guidance).toContain("oxfmt --list-different --config " + args);
    }
  },
);
