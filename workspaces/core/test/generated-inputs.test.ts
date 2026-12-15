import { afterEach, beforeEach, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { main, type Exit } from "../src/cli/index.ts";
import { version } from "../package.json";
import * as C from "../src/contracts/index.ts";
import * as S from "../src/snapshot/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

let root: string;
const input = "src/a/routeTree.gen.ts";
const caller = "src/a/index.ts";
const toml = 'version=1\n[pack]\nuse=["universal@1","typescript@1"]\n[policy]\nprofile="strict"';
const roles = (path: string) =>
  toml + "\n[roles]\ngenerated=" + JSON.stringify([path, "ignored/**"]);
const policy = `---
id: design
owner: team
kind: package
governs: ["src/**"]
---
## Design {#layers}
| Module | Root | Allowed dependencies |
| --- | --- | --- |
| a | src | none |
| b | src | a |`;

function write(path: string, text: string) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function git(...args: string[]) {
  const result = Bun.spawnSync(
    ["git", "-c", "user.email=test@example.org", "-c", "user.name=Test", ...args],
    { cwd: root },
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-generated-"));
  git("init", "-q");
  write("tenet.toml", roles(input));
  write(".gitignore", input + "\nignored/\n.tenet/\n");
  write(".contracts/design/CONTRACT.md", policy);
  write(caller, "import './routeTree.gen'; export const a = 1;");
  write("src/b/index.ts", "export const b = 2;");
  git("add", ".");
  git("commit", "-qm", "policy");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

function project(overlay: S.SnapshotOverlay = []) {
  return C.openProject({ root, base: null, cache: null, overlay }, standards);
}

function analysis(view: C.View) {
  const get: C.Analysis["read"]["get"] = (q, path) =>
    Effect.map(view.runtime.run(q, path), (t) => t.value);
  return { ...view, read: { get } };
}

scenario(
  "ignored sources close cycles and cross boundaries without becoming authored subjects",
  function* () {
    write(input, "import './index'; import '../b/index';");
    write("ignored/private.ts", "export const hidden = 1;");
    const p = yield* project();
    const { snapshot, graph, read } = analysis(p.head);
    expect(yield* read.get(snapshot.file, input)).toBeNull();
    expect(yield* read.get(snapshot.list, "src/a")).toEqual([caller]);
    expect((yield* read.get(graph.runtimeComponents, ".")).value).toEqual([[caller, input]]);
    expect((yield* read.get(graph.reverse, caller)).value).toEqual([input]);
    expect((yield* p.base.runtime.run(p.base.snapshot.projectedFile, input)).value).toBeNull();
    const { items } = yield* C.compile(p, "all", "mechanical");
    expect(items.filter((item) => item.target === input)).toEqual([]);
    const dag = items.find((item) => item.clause.endsWith("#module-dag"));
    if (!dag) throw Error("No boundary check");
    const result = yield* analyzers.inspect(analysis(p.head), dag);
    expect(result.failures.some((failure) => failure.path === input)).toBeTrue();
    const projected = C.compilerProjection(snapshot);
    const files = yield* C.compilerFiles(analysis(p.head));
    expect(files).toContain(input);
    expect(files).not.toContain("ignored/private.ts");
    const tsc = items.find((i) => i.binding.kind === "native" && i.binding.tool === "tsc");
    if (!tsc) throw Error("No compiler target");
    const plan = yield* analyzers.plan(analysis(p.head), tsc);
    expect(plan.files).toContain(input);
    const workspace = { ...analysis(p.head), workspace: true };
    expect((yield* analyzers.plan(workspace, tsc)).files).toContain(input);
    for (const tool of ["oxfmt", "oxlint"]) {
      const item = items.find((i) => i.binding.kind === "native" && i.binding.tool === tool);
      if (!item) throw Error("No " + tool + " target");
      const invocation = yield* analyzers.plan(workspace, item);
      expect(invocation.files).not.toContain(input);
      expect(invocation.argv.join(" ")).not.toContain(input);
    }
    const entry = yield* read.get(projected.file, input);
    if (!entry) throw Error("Missing compiler input");
    write(input, "export {};");
    expect(new TextDecoder().decode(yield* projected.bytes(entry.hash))).toContain("../b/index");
    expect(yield* S.changedSince(root, snapshot)).toBeTrue();
    expect(
      (yield* C.compile(p, "changed", "mechanical")).items.some((i) => i.target === caller),
    ).toBeTrue();
  },
);

scenario("absence, regeneration and explicit overlays have independent evidence", function* () {
  const absent = yield* project();
  const { graph, read } = analysis(absent.head);
  const missing = yield* read.get(graph.imports, caller);
  expect(missing.issues).toMatchObject([{ path: caller, input, kind: "generated_input" }]);
  expect(missing.gaps.join()).toContain("tenet check --all --mechanical");
  const key = yield* C.inventoryKey(absent, "all", "mechanical");
  write(input, "export const data = 42;");
  expect(yield* S.changedSince(root, absent.head.snapshot)).toBeTrue();
  const disk = yield* project();
  expect(yield* S.changedSince(root, disk.head.snapshot)).toBeFalse();
  expect(yield* C.inventoryKey(disk, "all", "mechanical")).not.toBe(key);
  const removed = yield* project([{ path: input, text: null }]);
  expect(removed.head.snapshot.id).toBe(absent.head.snapshot.id);
  expect(yield* C.inventoryKey(removed, "all", "mechanical")).not.toBe(key);
  expect(yield* S.changedSince(root, removed.head.snapshot)).toBeFalse();
  const edited = yield* project([{ path: input, text: "import './index';" }]);
  const current = analysis(edited.head);
  expect((yield* current.read.get(current.graph.reverse, caller)).value).toEqual([input]);
  expect(yield* current.read.get(current.snapshot.file, input)).toBeNull();
});

scenario(
  "only disk policy authorizes extra reads and visible Git members retain their provenance",
  function* () {
    const other = "ignored/other.ts";
    write(other, "export {};");
    const virtual = yield* project([{ path: "tenet.toml", text: roles(other) }]);
    const { read, snapshot } = analysis(virtual.head);
    expect(yield* read.get(snapshot.projectedFile, other)).toBeNull();
    const inline = yield* project([
      { path: "tenet.toml", text: roles(other) },
      { path: other, text: "export const virtual = true;" },
    ]);
    const edited = analysis(inline.head);
    expect(yield* edited.read.get(edited.snapshot.file, other)).toBeNull();
    expect(yield* edited.read.get(edited.snapshot.projectedFile, other)).not.toBeNull();
    const path = "src/a/source.ts";
    write("tenet.toml", roles(path));
    write(path, "export function source() {}");
    const untracked = analysis((yield* project()).head);
    expect(yield* untracked.read.get(untracked.snapshot.file, path)).toBeNull();
    git("add", path);
    git("commit", "-qm", "tracked");
    git("rm", "--cached", path);
    const staged = yield* project();
    expect((yield* staged.head.runtime.run(staged.head.snapshot.file, path)).value).not.toBeNull();
    const plan = yield* C.authorityPlan(staged);
    expect(plan.changes.find((c) => c.clause === "roles")?.lostSubjects).toContain(path);
  },
);

scenario("declared reads reject aliases, links and non-source capabilities", function* () {
  const captured = yield* S.capture(root, null);
  expect(yield* Effect.flip(C.parseConfig(roles("src//alias.ts/")))).toBeInstanceOf(
    C.ContractConfigError,
  );
  write("ignored/target.ts", "export {};");
  symlinkSync("target.ts", join(root, "ignored/link.ts"));
  symlinkSync("../src", join(root, "ignored/parent"));
  mkdirSync(join(root, "ignored/dir.ts"));
  for (const path of [
    "ignored/link.ts",
    "ignored/parent/missing.ts",
    "ignored/dir.ts",
    "../outside.ts",
    "ignored//target.ts",
    "node_modules/dep.ts",
    ".git/file.ts",
    ".contracts/other.ts",
    "vite.config.ts",
    "tsconfig.json",
    "package.json",
    "bun.lock",
    "scripts/check.ts",
  ]) {
    expect(yield* Effect.flip(S.captureGenerated(captured, [path]))).toBeInstanceOf(
      S.SnapshotInvalidError,
    );
  }
  expect(
    yield* Effect.flip(
      S.captureGenerated(captured, [input, input.toUpperCase().replace(".TS", ".ts")]),
    ),
  ).toBeInstanceOf(S.SnapshotInvalidError);
});

async function invoke(args: string[], expected: Exit = 0) {
  let out = "";
  let err = "";
  const code = await Effect.runPromise(
    main(args, version, {
      cwd: () => root,
      out: (s) => (out += s),
      err: (s) => (err += s),
    }),
  );
  expect(code, err || out.slice(0, 500)).toBe(expected);
  return out;
}

test("a clean Git index cannot hide a regenerated input or a missing generator result", async () => {
  const check = ["check", "--mechanical", "--all", "--clause", "universal@1#module-dag"];
  write(input, "export const a = 1;");
  await invoke(check);
  const status = async () => {
    const value: unknown = JSON.parse(await invoke(["status", "--json"]));
    return value;
  };
  expect(await status()).toMatchObject({ repository: { freshness: "current" } });
  write(input, "export const a = 2;");
  expect(await status()).toMatchObject({ repository: { freshness: "changed" } });
  const overlay = JSON.stringify([{ path: input, text: null }]);
  const missing = await invoke([...check, "--overlay", overlay], 2);
  expect(missing).toContain(caller);
  expect(missing).toContain(input);
  expect(await status()).toMatchObject({ repository: { freshness: "changed" } });
  const placement = await invoke(["status", input]);
  expect(placement).toContain(caller);
  rmSync(join(root, input));
  const message = await invoke(["status", "--strict"]);
  expect(message.split(input)).toHaveLength(2);
  expect(message).toContain("disk");
  expect(message).toContain("overlay");
});

test("unmatched includes stay advisory and callers lead the expected edits", async () => {
  write(input, "export {};");
  write(
    ".contracts/design/CONTRACT.md",
    policy.replace('"src/**"', '"src/**", "gone/**", "old.ts"'),
  );
  write("src/a/consumer.ts", "import './index'");
  const status = await invoke(["status", "--strict"]);
  expect(status).toContain("2 unmatched includes in 1 active contract");
  const guide = await invoke(["status", caller]);
  expect(guide).toContain("src/a/consumer.ts");
  expect(guide.indexOf("src/a/consumer.ts")).toBeLessThan(guide.indexOf(".contracts/"));
});
