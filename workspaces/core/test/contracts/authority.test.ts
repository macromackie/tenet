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

import { fingerprint } from "../../src/snapshot/index.ts";
const path = ".contracts/core/CONTRACT.md";
const doc =
  '---\nid: api\nowner: trusted\nkind: machine\ngoverns: ["src/**"]\n---\n## Keep {#old}\nPreserve behavior.';
const decisions = ".contracts/decisions.yaml";
const open = () => C.openProject({ root, base: null }, []);
scenario(
  "a bound replacement requires the trusted base owner and both effective revisions",
  function* () {
    git("init", "-q");
    write(path, doc);
    write("src/a.ts", "export const a=1");
    commit();
    write(
      path,
      doc
        .replace("trusted", "proposed")
        .replace("kind:", "replaces: {new: [api#old]}\nkind:")
        .replace("{#old}", "{#new}"),
    );
    const { base, head } = yield* open();
    const from = yield* C.effectiveRequirement(base.policy, "api#old");
    const to = yield* C.effectiveRequirement(head.policy, "api#new");
    const record =
      "decisions:\n  - id: allow\n    owner: trusted\n    replaces: [api#old]\n    successor: [api#new]\n    reason: Approved transition\n    from: " +
      from +
      "\n    to: " +
      to;
    write(decisions, record);
    expect((yield* C.plan(yield* open())).changes[0]?.decision?.id).toBe("allow");
    for (const bad of [record.replace("trusted", "proposed"), record.replace(to, from)]) {
      write(decisions, bad);
      const result = yield* C.plan(yield* open());
      expect(result.changes[0]?.decision).toBeNull();
      expect(result.claims.some((c) => c.scope === "equivalence")).toBe(true);
    }
  },
);
scenario(
  "narrowing cannot hide a new defect and the old policy still runs over current code",
  function* () {
    git("init", "-q");
    write(path, doc + "\n## Stop {#stop}");
    write("src/a.ts", "export const good=true");
    write("src/b.ts", "export const ok=true");
    commit();
    write(path, (doc + "\n## Stop {#stop}").replace("src/**", "src/a.ts"));
    write("src/b.ts", "export const ok=false");
    const result = yield* C.plan(yield* open());
    expect(result.changes[0]?.lostSubjects).toEqual(["src/b.ts"]);
    const claims = result.claims.filter((c) => c.scope === "behavior" && c.clause === "api#old");
    expect(claims.map((c) => c.cell).sort()).toEqual([
      "base/base",
      "base/head",
      "head/base",
      "head/head",
    ]);
    expect(claims.find((c) => c.cell === "base/head")).toMatchObject({
      blocking: true,
      governed: result.paths.find((s) => s.paths.join(",") === "src/a.ts,src/b.ts")?.id,
    });
    expect(claims.find((c) => c.cell === "head/base")?.blocking).toBe(false);
    const grouped = result.claims.filter((c) => c.scope === "scope-loss");
    expect(grouped).toHaveLength(1);
    expect(
      result.sets.find((s) => s.id === grouped[0]?.subjects)?.members.map((m) => m.id),
    ).toEqual(["api#old", "api#stop"]);
    rmSync(join(root, path));
    expect((yield* C.plan(yield* open())).rows[0]?.removed).toBe(true);
  },
);
scenario("production loss requires a single root approval for the exact role maps", function* () {
  git("init", "-q");
  const policy = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"\n';
  const standard: C.Standard = {
    id: "universal@1",
    digest: fingerprint("sizes"),
    rules: [
      {
        clause: "universal@1#file-ceiling",
        text: "size",
        scope: "file",
        domain: "file",
        tool: null,
      },
    ],
  };
  const project = () => C.openProject({ root, base: null }, [standard]);
  write(path, doc);
  write("tenet.toml", policy);
  write("src/a.ts", "export const a=1");
  commit();
  write("tenet.toml", policy + '[roles]\ntest=["src/a.ts"]');
  const { base, head } = yield* project();
  const { from, to } = C.roleAuthority(base.policy, head.policy);
  const record =
    "decisions:\n  - id: roles\n    owner: trusted\n    replaces: [roles]\n    successor: [roles]\n    reason: Test fixture\n    from: " +
    from +
    "\n    to: " +
    to;
  write(decisions, record);
  const change = (yield* C.plan(yield* project())).changes.find((c) => c.clause === "roles");
  expect(change?.lostSubjects).toEqual(["src/a.ts"]);
  expect(change?.decision?.id).toBe("roles");
  write(decisions, record.replace(to, from));
  expect((yield* C.plan(yield* project())).changes[0]?.decision).toBeNull();
});
scenario("topology bytes expire authority even if the package map is unchanged", function* () {
  git("init", "-q");
  write(path, doc.replace("kind:", "topology: deps.json\nkind:"));
  write("deps.json", "{}");
  write("src/a.ts", "export const a=1");
  commit();
  write("deps.json", "{ }");
  const result = yield* C.plan(yield* open());
  expect(result.changes[0]?.clause).toBe("api#old");
  expect(result.changes[0]?.decision).toBeNull();
});
