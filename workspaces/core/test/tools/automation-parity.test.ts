import { committed, fixture, write, effectTest } from "../fixture.ts";
import { headProbe, config } from "./probe.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { openProject } from "../../src/contracts/index.ts";
import { standards } from "../../src/tools/index.ts";
import { semanticChanges } from "../../src/contracts/automation/runner-inventory.ts";

const policy = config("universal@3");
const ci = ".github/workflows/check.yml";
const sha = "c".repeat(40);
const check = Effect.fnUntraced(function* (root: string, name: string) {
  return (yield* headProbe(root, "universal@3#" + name)).receipt;
});

effectTest(
  "entry points reach executable dependencies but a dead cycle cannot root itself",
  function* () {
    const root = yield* committed({ "tenet.toml": policy, "scripts/old.sh": "echo old" });
    const files = {
      "scripts/a.mjs": 'import "./b.mjs"',
      "scripts/b.mjs": 'import "./a.mjs"',
      "scripts/run.ts":
        'import {spawn as run} from "node:child_process";run("sh",["scripts/load.sh"]);',
      "scripts/load.sh": ". scripts/lib.sh",
      "scripts/lib.sh": "true",
      "scripts/manual.mjs": "export {}",
      "scripts/cli.js": "export {}",
      "scripts/discover.test.ts": 'test("ok",verify)',
      "scripts/ci.sh": "true",
      "README.md": "Run `node scripts/manual.mjs` to inspect a release.",
      "package.json": JSON.stringify({
        bin: { tool: "scripts/cli.js" },
        scripts: { start: "bun scripts/run.ts" },
      }),
      "mise-tasks/deploy": "bash .config/deploy.sh",
      ".config/deploy.sh": "true",
      [ci]: "jobs: {ci: {steps: [{run: 'sh scripts/ci.sh'}]}}",
    };
    for (const [file, body] of Object.entries(files)) write(root, file, body);
    const result = yield* check(root, "automation-reachability");
    expect(result.gaps).toEqual([]);
    expect(result.diagnostics.map((d) => d.location?.path)).toEqual([
      "scripts/a.mjs",
      "scripts/b.mjs",
    ]);
    expect(result.inheritedDiagnostics?.map((d) => d.location?.path)).toEqual(["scripts/old.sh"]);
    write(root, "mise-tasks/select", 'node "scripts/${NAME}.mjs"');
    write(root, ".config/dead.sh", "echo unused");
    const dynamic = yield* check(root, "automation-reachability");
    expect(dynamic.gaps.join(" ")).toContain("mise-tasks/select");
    expect(dynamic.diagnostics.map((d) => d.location?.path)).toEqual([".config/dead.sh"]);
  },
);

effectTest("static checks must run, include the target and check JavaScript", function* () {
  const rule = "automation-checks";
  const root = yield* committed({ "tenet.toml": policy });
  write(root, "scripts/one.mjs", "export {}");
  write(root, "scripts/two.ts", "export {}");
  write(root, "scripts/other.ts", "export {}");
  write(root, "tsconfig.json", '{"extends":"./config/base.json","exclude":["scripts/other.ts"]}');
  const base = (checkJs: boolean) =>
    JSON.stringify({ include: ["../scripts/**/*"], compilerOptions: { checkJs, allowJs: true } });
  write(root, "config/base.json", base(false));
  write(root, "mise.toml", '[tasks.check]\nrun="oxlint scripts"');
  expect((yield* check(root, rule)).diagnostics).toHaveLength(3);
  write(root, "mise.toml", '[tasks.check]\nrun=["tsc -p tsconfig.json --noEmit","oxlint scripts"]');
  expect((yield* check(root, rule)).diagnostics.map((d) => d.location?.path)).toEqual([
    "scripts/one.mjs",
    "scripts/other.ts",
  ]);
  write(root, "config/base.json", base(true));
  write(root, "tsconfig.json", '{"extends":"./config/base.json"}');
  expect((yield* check(root, rule)).result).toBe("pass");
});

effectTest(
  "shell and workflow validation leave substantial interpreter payloads unchecked",
  function* () {
    const root = yield* committed({ "tenet.toml": policy });
    write(root, "mise.toml", '[tasks.check]\nrun=["shellcheck scripts/*.sh","actionlint"]');
    write(root, "scripts/wrap.sh", "#!/bin/sh\npython - <<'PY'\nprint(1)\nPY");
    write(
      root,
      ci,
      "jobs:\n  test:\n    steps:\n      - run: |\n          python - <<'PY'\n          for p in paths: print(p)\n          PY",
    );
    const result = yield* check(root, "automation-checks");
    expect(result.diagnostics.map((d) => d.location)).toMatchObject([{ path: ci, line: 6 }]);
  },
);

function workflow(tasks: string[], revision = sha) {
  return JSON.stringify({
    jobs: Object.fromEntries(
      tasks.map((task, i) => [
        "job" + i,
        {
          steps: [
            { uses: "actions/checkout@" + revision },
            { run: "bun install --frozen-lockfile" },
            { run: "mise run " + task },
          ],
        },
      ]),
    ),
  });
}

effectTest("parallel CI must exercise each guarantee once with pinned inputs", function* () {
  const root = yield* committed({
    "tenet.toml": policy,
    "mise.toml":
      '[tasks.check]\ndepends=["unit","lint"]\n[tasks.unit]\nrun="bun test"\n[tasks.lint]\nrun="oxlint ."',
    [ci]: workflow(["check"]),
  });
  write(root, ci, workflow(["unit", "lint"]));
  const rule = "verification-parity";
  expect((yield* check(root, rule)).result).toBe("pass");
  write(root, ci, workflow(["unit", "unit"]));
  const result = yield* check(root, rule);
  expect(result.diagnostics.map((d) => d.location?.path)).toEqual([ci, "mise.toml"]);
  write(root, ci, workflow(["check"], "v4").replace(" --frozen-lockfile", ""));
  expect((yield* check(root, rule)).diagnostics.map((d) => d.location?.path)).toEqual([ci, ci]);
});

effectTest(
  "semantic evidence locates an unconsumed switch, fallback and redundant ownership",
  function* () {
    const root = yield* committed({ "tenet.toml": policy, "src/a.ts": "export const LIMIT=12;" });
    write(
      root,
      "src/b.ts",
      "export const LIMIT=12;export const read=x=>load(x);export function validate(x){guard(x);return load(x)}",
    );
    write(root, "src/c.ts", 'export * from "./b";');
    write(
      root,
      "src/main.ts",
      'import "./c";process.env.UNUSED="secret"; const mode=process.env.MODE??process.env.OLD_MODE;function run(){try{return start(mode)}catch{return false}}',
    );
    const project = yield* openProject({ root, base: null }, standards);
    const result = yield* semanticChanges(project.base, project.head);
    expect(result.configuration.unconsumed.map((f) => f.name)).toEqual(["UNUSED"]);
    expect(result.configuration.added.map((f) => f.kind)).toContain("legacy-alias");
    expect(result.configuration.added.map((f) => f.kind)).toContain("catch-default");
    expect(result.ownership.wrappers.map((w) => [w.name, w.singleConsumer])).toEqual([
      ["read", true],
      ["src/c.ts", true],
    ]);
    expect(result.ownership.duplicates[0]?.map((f) => f.at.path)).toEqual(["src/a.ts", "src/b.ts"]);
  },
);

effectTest(
  "file task sharding needs execution and reconciliation even if the planner succeeds",
  function* () {
    const root = yield* committed({
      "tenet.toml": policy,
      "mise-tasks/check": 'exec bun scripts/check.ts "$@"',
      "scripts/check.ts": "export {}",
    });
    const rule = "verification-parity";
    const schedule = (steps: string[]) =>
      write(
        root,
        ci,
        JSON.stringify({
          jobs: {
            verify: {
              steps: steps.map((flags) => ({ run: "mise exec -- mise-tasks/check " + flags })),
            },
          },
        }),
      );
    schedule(["--matrix", "--job core out", "--reconcile out"]);
    expect((yield* check(root, rule)).result).toBe("pass");
    schedule(["--matrix", "--reconcile out"]);
    expect((yield* check(root, rule)).result).toBe("fail");
    schedule(["--matrix", "--job core out"]);
    expect((yield* check(root, rule)).result).toBe("fail");
  },
);

effectTest(
  "resolved script roots and temporary directories preserve reachability evidence",
  function* () {
    const root = yield* fixture({
      "tenet.toml": policy,
      "mise-tasks/run": `root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
node scripts/live.mjs
node "scripts/\${NAME}.mjs"
stage=$(mktemp -d /tmp/test-XXXXXX)
cd "$stage/project"
node outside.js`,
      "scripts/live.mjs": "export {}",
    });
    const rule = "automation-reachability";
    const proof = yield* check(root, rule);
    expect(proof.gaps).toEqual([]);
    expect(proof.diagnostics).toEqual([]);
    write(root, "scripts/unknown.mjs", "export {}");
    expect((yield* check(root, rule)).gaps.join()).toContain("dynamic invocation");
    write(root, "mise-tasks/run", 'cd "$UNKNOWN"\nnode scripts/live.mjs');
    expect((yield* check(root, rule)).gaps.join()).toContain("unresolved working directory");
  },
);
