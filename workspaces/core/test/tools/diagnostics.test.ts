import { expect } from "bun:test";
import { committed, effectTest, write } from "../fixture.ts";
import { config, headProbe, open, inventory, target } from "./probe.ts";

for (const origin of ["x.ts", "a/start.ts", "b/private.ts"]) {
  effectTest("folder and import comparisons isolate a baseline gap in " + origin, function* () {
    const files = {
      "tenet.toml": config("universal@2"),
      "a/start.ts": "export {}",
      "b/index.ts": "export {}",
      "b/private.ts": 'import "../a/start"',
      "x.ts": "export {}",
    };
    const root = yield* committed({ ...files, [origin]: 'import "./missing"' });
    write(root, "b/private.ts", files["b/private.ts"]);
    write(root, "a/start.ts", 'import "../b/private"');
    for (const rule of ["folder-dag", "public-entries"]) {
      const { receipt } = yield* headProbe(root, "universal@2#" + rule);
      expect(receipt.gaps.join()).toContain("Base: " + origin);
      expect(receipt.comparisons).toEqual([origin === "x.ts" ? "absent" : "inconclusive"]);
    }
  });
}

effectTest(
  "hazard comparisons keep inherited sites and isolate incomplete dependencies",
  function* () {
    const root = yield* committed({
      "tenet.toml": config("universal@2"),
      "a.ts": 'export function run(){ Bun.spawn(["true"]) }',
      "b.ts": 'import "./x"',
      "x.ts": "export function call(o,k){o[k]()}",
      "c.ts": "export {}",
    });
    write(root, "b.ts", 'import "./x";eval(code)');
    write(root, "c.ts", "export {};eval(code)");
    const { receipt } = yield* headProbe(root, "universal@2#hazard-discovery");
    expect(receipt.inheritedDiagnostics?.map((d) => d.location?.path)).toEqual(["a.ts"]);
    expect(receipt.comparisons).toEqual(["inconclusive", "absent"]);
  },
);

const ci = ".github/workflows/check.yml";
const rule = "universal@3#verification-parity";
const tasks = `[tasks.check]
depends=["source","//libs/*:test"]
[tasks.source]
depends=["shared","docs"]
[tasks.shared]
depends=["docs"]
[tasks.docs]
run=["python3 links.py", """
if git grep typo; then
  exit 1
else
  test "$?" -eq 1
fi
"""]`;
const dispatch = `case "$GROUP" in
docs) mise run docs ;;
source)
  if test -n "$CHANGED"; then
    mise run shared ::: //libs/a:test
  else
    mise run source ::: //libs/a:test
  fi
  ;;
esac`;

effectTest(
  "exclusive CI arms share dependencies but separate invocations repeat checks",
  function* () {
    const root = yield* committed({
      "tenet.toml": config("universal@3"),
      "mise.toml": tasks,
      "libs/a/mise.toml": '[tasks.test]\nrun="bun test"',
      "scripts/check.sh": dispatch,
    });
    write(root, ci, "jobs: {ci: {steps: [{run: 'bash scripts/check.sh'}]}}");
    const clean = (yield* headProbe(root, rule)).receipt;
    expect(clean.gaps).toEqual([]);
    expect(clean.diagnostics).toEqual([]);
    write(
      root,
      "scripts/check.sh",
      dispatch.replace("mise run docs ;;", "mise run docs; mise run shared ;;"),
    );
    const repeated = (yield* headProbe(root, rule)).receipt;
    expect(repeated.diagnostics).toHaveLength(1);
    expect(repeated.diagnostics[0]?.observed).toContain("python3 links.py");
    expect(repeated.diagnostics[0]?.observed).toContain("shared");
    write(root, "scripts/check.sh", "mise run source ::: //libs/a:missing");
    expect((yield* headProbe(root, rule)).receipt.gaps.join()).toContain("//libs/a:missing");
  },
);

effectTest("matrix selection cannot credit an unscheduled case arm", function* () {
  const root = yield* committed({
    "tenet.toml": config("universal@3"),
    "mise.toml": tasks,
    "libs/a/mise.toml": '[tasks.test]\nrun="bun test"',
    "scripts/check.sh": dispatch,
  });
  const jobs = {
    ci: {
      strategy: { matrix: { group: ["docs", "source"] } },
      steps: [
        {
          if: "matrix.group == 'docs'",
          env: { GROUP: "${{ matrix.group }}" },
          run: "bash scripts/check.sh",
        },
      ],
    },
  };
  write(root, ci, JSON.stringify({ jobs }));
  const result = (yield* headProbe(root, rule)).receipt;
  expect(result.diagnostics.map((d) => d.location?.path)).toEqual(["libs/a/mise.toml"]);
  const run =
    'if [[ "$GROUP" == docs ]]; then mise run docs; else mise run source ::: //libs/a:test; fi';
  const step = { run, env: { GROUP: "${{ matrix.group }}" } };
  const matrix = { group: ["docs", "source"], exclude: [{ group: "source" }] };
  const workflow = (strategy: object) =>
    JSON.stringify({ jobs: { ci: { strategy, steps: [step] } } });
  write(root, ci, workflow({ matrix }));
  expect((yield* headProbe(root, rule)).receipt.diagnostics).toHaveLength(1);
  write(root, ci, workflow({ matrix: { ...matrix, include: [{ group: "source" }] } }));
  expect((yield* headProbe(root, rule)).receipt.result).toBe("pass");
});

effectTest(
  "workspace dispatch expands bounded task alternatives and rejects unknown mutations",
  function* () {
    const root = yield* committed({
      "tenet.toml": config("universal@3"),
      "mise.toml": tasks + '\n[tasks.affected]\nrun="node scripts/select.ts"',
      "libs/a/mise.toml": '[tasks.test]\nrun="bun test"',
      "libs/a/package.json": '{"name":"a"}',
      "libs/b/mise.toml": '[tasks.types]\nrun="tsc -p ."',
      "libs/b/package.json": '{"name":"b"}',
    });
    const script = `import {execFileSync} from "node:child_process";
const affected = [{path:"libs/a"},{path:"libs/b"},{path:"libs/c"}];
const tasks = [shared ? "shared" : "docs"];
for (const {path} of affected) {
  if (path === "libs/c") continue;
  tasks.push(\`//\${path}:\${path === 'libs/b' ? 'types' : 'test'}\`);
}
if (changed) tasks.push("//libs/a:test");
execFileSync("mise",["run", ...tasks.flatMap((task,i)=>i ? [":::",task] : [task])]);`;
    write(root, ci, "jobs: {ci: {steps: [{run: 'mise run affected'}]}}");
    write(root, "scripts/select.ts", script);
    const clean = (yield* headProbe(root, rule)).receipt;
    expect(clean.gaps).toEqual([]);
    expect(clean.diagnostics).toEqual([]);
    write(root, "scripts/select.ts", script.replace("if (changed)", "mutate(tasks); if (changed)"));
    expect((yield* headProbe(root, rule)).receipt.gaps.join()).toContain("scripts/select.ts");
  },
);

const nomination = (name: string) => `---
id: ${name}
kind: function
owner: api
governs: ["**/*.ts"]
example: {path: ${name}.ts, export: run, shape: function}
---
## Run {#run}
Run safely.
`;

effectTest(
  "shared operation gaps retain both example consumers and distinct export sites",
  function* () {
    const source = 'import "./registry"; export function run(){}';
    const root = yield* committed({
      "tenet.toml":
        config("universal@2") +
        `[[hazard]]
id="sql"
owner="api"
rule="raw-sql"
reason="legacy"
removal="replace"
path="unsafe/db.ts"
entry="main.ts"
[hazard.tests]
containment=["bun","test.ts"]
failure=["bun","test.ts"]`,
      ".contracts/a/CONTRACT.md": nomination("a"),
      ".contracts/b/CONTRACT.md": nomination("b"),
      "main.ts": 'import "./a";import "./b"',
      "a.ts": source,
      "b.ts": source,
      "registry.ts": "export const alpha={run:()=>1};export const beta={run:()=>2};",
    });
    const probes = yield* open(yield* inventory(root));
    const examples = probes.menu.targets.filter((t) => t.tool === "universal@1#canonical-examples");
    expect(examples).toHaveLength(2);
    const proof = (yield* probes.await(target(probes, "universal@1#hazard-containment"))).receipt;
    const sites = proof.gaps.filter(
      (g) => !g.startsWith("Base: ") && g.includes("aggregate export"),
    );
    expect(sites).toHaveLength(2);
    for (const example of examples) {
      const { receipt } = yield* probes.await(example.id);
      expect(receipt.covered).toEqual([]);
      const groups = receipt.gaps.filter(
        (g) => !g.startsWith("Base: ") && g.includes("aggregate export"),
      );
      expect(groups).toHaveLength(1);
      expect(groups[0]).toContain(proof.key);
      const numbers = sites.map((gap) => proof.gaps.indexOf(gap) + 1);
      expect(groups[0]).toContain("(gaps " + numbers.join(", ") + ")");
    }
  },
);

effectTest("unconsumed export groups preserve each affected binding in its file", function* () {
  const root = yield* committed({
    "tenet.toml": config("universal@2"),
    ".contracts/a/CONTRACT.md": nomination("a"),
    "main.ts": 'import {run} from "./a";run()',
    "a.ts": "export function run(){}\nexport const x=1;\nexport const y=2;",
  });
  const probes = yield* open(yield* inventory(root));
  const { receipt } = yield* probes.await(target(probes, "universal@1#canonical-examples"));
  const exports = receipt.gaps.filter((gap) => gap.includes("Unconsumed export"));
  expect(exports).toHaveLength(1);
  expect(exports[0]).toContain("x at 2:");
  expect(exports[0]).toContain("y at 3:");
});
