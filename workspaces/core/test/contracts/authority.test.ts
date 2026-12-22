import { gitScenario } from "../fixture.ts";
import { roleAuthority } from "../../src/contracts/policy/decision-validation.ts";
import { effectiveRequirement } from "../../src/contracts/policy/requirements.ts";
import * as C from "../../src/contracts/index.ts";
import { expect } from "bun:test";
import { fingerprint } from "../../src/snapshot/index.ts";
const path = ".contracts/core/CONTRACT.md";
const doc =
  '---\nid: api\nowner: trusted\nkind: machine\ngoverns: ["src/**"]\n---\n## Keep {#old}\nPreserve behavior.';
const decisions = ".contracts/decisions.yaml";
const open = (root: string) => C.openProject({ root, base: null }, []);
gitScenario(
  "a bound replacement requires the trusted base owner and both effective revisions",
  function* ({ root, write, commit }) {
    yield* write(path, doc);
    yield* write("src/a.ts", "export const a=1");
    yield* commit();
    yield* write(
      path,
      doc
        .replace("trusted", "proposed")
        .replace("kind:", "replaces: {new: [api#old]}\nkind:")
        .replace("{#old}", "{#new}"),
    );
    const { base, head } = yield* open(root);
    const from = yield* effectiveRequirement(base.policy, "api#old");
    const to = yield* effectiveRequirement(head.policy, "api#new");
    const record =
      "decisions:\n  - id: allow\n    owner: trusted\n    replaces: [api#old]\n    successor: [api#new]\n    reason: Approved transition\n    from: " +
      from +
      "\n    to: " +
      to;
    yield* write(decisions, record);
    expect((yield* C.plan(yield* open(root))).changes[0]?.decision?.id).toBe("allow");
    for (const bad of [record.replace("trusted", "proposed"), record.replace(to, from)]) {
      yield* write(decisions, bad);
      const result = yield* C.plan(yield* open(root));
      expect(result.changes[0]?.decision).toBeNull();
      expect(result.claims.some((c) => c.scope === "equivalence")).toBe(true);
    }
  },
);
gitScenario(
  "narrowing cannot hide a new defect and the old policy still runs over current code",
  function* ({ git, root, write, commit }) {
    yield* write(path, doc + "\n## Stop {#stop}");
    yield* write("src/a.ts", "export const good=true");
    yield* write("src/b.ts", "export const ok=true");
    yield* commit();
    yield* write(path, (doc + "\n## Stop {#stop}").replace("src/**", "src/a.ts"));
    yield* write("src/b.ts", "export const ok=false");
    const result = yield* C.plan(yield* open(root));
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
    yield* git("rm", "-f", path);
    expect((yield* C.plan(yield* open(root))).rows[0]?.removed).toBe(true);
  },
);
gitScenario(
  "production loss requires a single root approval for the exact role maps",
  function* ({ root, write, commit }) {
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
    yield* write(path, doc);
    yield* write("tenet.toml", policy);
    yield* write("src/a.ts", "export const a=1");
    yield* commit();
    yield* write("tenet.toml", policy + '[roles]\ntest=["src/a.ts"]');
    const { base, head } = yield* project();
    const { from, to } = roleAuthority(base.policy, head.policy);
    const record =
      "decisions:\n  - id: roles\n    owner: trusted\n    replaces: [roles]\n    successor: [roles]\n    reason: Test fixture\n    from: " +
      from +
      "\n    to: " +
      to;
    yield* write(decisions, record);
    const change = (yield* C.plan(yield* project())).changes.find((c) => c.clause === "roles");
    expect(change?.lostSubjects).toEqual(["src/a.ts"]);
    expect(change?.decision?.id).toBe("roles");
    yield* write(decisions, record.replace(to, from));
    expect((yield* C.plan(yield* project())).changes[0]?.decision).toBeNull();
  },
);
gitScenario(
  "topology bytes expire authority even if the package map is unchanged",
  function* ({ root, write, commit }) {
    yield* write(path, doc.replace("kind:", "topology: deps.json\nkind:"));
    yield* write("deps.json", "{}");
    yield* write("src/a.ts", "export const a=1");
    yield* commit();
    yield* write("deps.json", "{ }");
    const result = yield* C.plan(yield* open(root));
    expect(result.changes[0]?.clause).toBe("api#old");
    expect(result.changes[0]?.decision).toBeNull();
  },
);
