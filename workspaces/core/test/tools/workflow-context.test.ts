import { fixture, effectTest, committed } from "../fixture.ts";
import { inventory, config, open, target } from "./probe.ts";
import { languageCoverage } from "../../src/contracts/guidance/language-coverage.ts";
import { expect } from "bun:test";
import { automation } from "../../src/contracts/index.ts";
import { resolveCommand, roleAssignment } from "../../src/graph/index.ts";

const workflow = ".github/workflows/check.yml";
const tasks = {
  "tenet.toml": config("universal@3"),
  "mise.toml": '[tasks.check]\nrun=["mise -C client run check","mise --cd server run check"]',
  "client/mise.toml": '[tasks.check]\ndir="{{ config_root }}/src"\nrun="bun test"',
  "server/.mise.toml": '[tasks.check]\ndepends=["lint"]\n[tasks.lint]\nrun="oxlint ."',
};
const ci = `
defaults:
  run:
    working-directory: client
    shell: bash
jobs:
  app:
    steps:
      - run: mise run check
  api:
    defaults:
      run:
        working-directory: server
    steps:
      - run: mise run check
      - run: python -c 'print(1)'
        working-directory: .
`;

effectTest("workflow, job and step directories select distinct checks", function* () {
  const root = yield* committed({ ...tasks, [workflow]: ci });
  const view = yield* inventory(root);
  const { graph } = yield* automation(view.project.head);
  expect(graph.workflows[0]?.commands.map((c) => c.cwd)).toEqual(["client", "server", "."]);
  const probes = yield* open(view);
  const result = yield* probes.await(target(probes, "universal@3#verification-parity"));
  expect(result.receipt.gaps).toEqual([]);
  expect(result.receipt.diagnostics).toEqual([]);
});

effectTest(
  "mise searches ancestors, resolves task directories, and leaves dynamic cwd open",
  function* () {
    const run =
      "cd client/src && mise run check\nmise --cd=../../server run check\nbun --cwd=.. run lint\ncd $HERE && mise run check";
    const view = yield* inventory(
      yield* fixture({
        ...tasks,
        [workflow]: JSON.stringify({ jobs: { build: { steps: [{ run }] } } }),
      }),
    );
    const { graph } = yield* automation(view.project.head);
    const commands = graph.workflows[0]?.commands ?? [];
    expect(
      commands
        .filter((c) => c.argv[0] === "mise")
        .map((c) => resolveCommand(graph, c))
        .filter(Boolean),
    ).toEqual(["mise:client:check", "mise:server:check"]);
    expect(graph.searched.has("client/src/mise.toml")).toBe(true);
    expect(graph.commands.get("mise:client:check")?.[0]?.cwd).toBe("client/src");
    expect(commands.find((c) => c.argv[0] === "bun")?.cwd).toBe("client");
    expect(graph.gaps.join()).toContain("directory");
  },
);

effectTest(
  "Bazel, OpenTofu and embedded programs stay separate from Python packages",
  function* () {
    const files = {
      "MODULE.bazel": "module(name='root')",
      "MODULE.bazel.lock": "{}",
      "lib/BUILD.bazel": "load('//:defs.bzl', 'run')",
      "defs.bzl": "def run(): pass",
      "dev/main.tf": "",
      "prod/.terraform.lock.hcl": "",
      "mise.toml": '[tasks.check]\nrun=["tofu -chdir=dev validate", "bazel test //..."]',
      "src/lib.rs":
        'fn run(){ Command::new("python3").args(["-c", r#"import json; json.load(file)"#]).status(); }',
      "scripts/setup.sh": "python3 - <<'PY'\nprint(1)\nPY",
    };
    const coverage = languageCoverage(Object.keys(files));
    expect(coverage.map((l) => l.language)).toEqual(["rust", "bazel", "opentofu"]);
    expect(coverage.find((l) => l.language === "opentofu")?.roots).toEqual(["dev", "prod"]);
    expect(roleAssignment("MODULE.bazel.lock").role).toBe("generated");
    const view = yield* inventory(
      yield* fixture({ ...files, "tenet.toml": config("universal@3", "python@1") }),
    );
    const { graph, builds } = yield* automation(view.project.head);
    expect(builds.opentofu.get("dev")?.map((c) => c.argv)).toEqual([["tofu", "validate"]]);
    expect(builds.opentofu.get("prod")).toEqual([]);
    expect(builds.bazel.get(".")?.[0]?.argv).toEqual(["bazel", "test", "//..."]);
    expect(graph.programs.find((p) => p.at.path.endsWith(".rs"))?.body).toContain(
      "json.load(file)",
    );
    expect(graph.programs.map((p) => [p.at.path, p.substantial]).sort()).toEqual([
      ["scripts/setup.sh", false],
      ["src/lib.rs", true],
    ]);
    expect(graph.commands.get("mise:.:check")?.[0]?.cwd).toBe("dev");
  },
);

effectTest("matrix directories expand independently of the inherited shell", function* () {
  const jobs = {
    build: {
      strategy: { matrix: { dir: ["client", "server"] } },
      defaults: { run: { shell: "bash" } },
      steps: [
        { run: "mise run check" },
        { run: "print(1)", shell: "python", "working-directory": "." },
      ],
    },
  };
  const view = yield* inventory(
    yield* fixture({
      ...tasks,
      [workflow]: JSON.stringify({
        defaults: { run: { "working-directory": "${{ matrix.dir }}", shell: "python" } },
        jobs,
      }),
    }),
  );
  const { graph } = yield* automation(view.project.head);
  const job = graph.workflows[0];
  expect(job?.commands.map((c) => c.cwd)).toEqual(["client", "server"]);
  expect(new Set(job?.commands.map((c) => c.context?.matrix)).size).toBe(2);
  expect(job?.programs.map((p) => p.language)).toEqual(["python", "python"]);
});

effectTest(
  "checkout loops inherit literals and isolate directory changes and uncertainty",
  function* () {
    const run = [
      'sub="src"',
      "for tree in client server; do",
      "  (",
      '    cd "$tree"',
      '    (cd "${sub}" && mise run build)',
      "    sub=other",
      "    mise run check",
      "  )",
      "done",
      '(cd "$unknown" && mise run a && mise run b)',
      "mise run test",
    ].join("\n");
    const root = yield* fixture({
      ...tasks,
      [workflow]: JSON.stringify({ jobs: { ci: { steps: [{ run }] } } }),
    });
    const { graph } = yield* automation((yield* inventory(root)).project.head);
    const commands = graph.workflows[0]?.commands.filter((c) => c.argv[0] === "mise");
    expect(commands?.filter((c) => !c.cwd.includes("$")).map((c) => [c.cwd, c.argv[2]])).toEqual([
      ["client/src", "build"],
      ["client", "check"],
      ["server/src", "build"],
      ["server", "check"],
      [".", "test"],
    ]);
    expect(commands?.filter((c) => c.cwd === "$").map((c) => c.argv[2])).toEqual(["a", "b"]);
    expect(graph.gaps).toHaveLength(1);
    expect(graph.gaps[0]).toContain(workflow + ":10");
  },
);
