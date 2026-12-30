import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { build } from "../build.ts";
import { issuePage, rulesForPaths, startingContracts, summary } from "../src/cli.ts";
import { loadContracts } from "../src/contracts.ts";
import { EVERYTHING, freeze } from "../src/git.ts";
import { branchReview, tenetFolder } from "../src/memory.ts";
import { digest } from "../src/question.ts";
import { contract, FILES, problem, Repository } from "./fixture.ts";

/** The compiled file, because that is what people run, and compiling changes how files and threads are found. */
const TENET = await build();
function tenet(repository: Repository, ...args: string[]) {
  const env = { ...process.env, OPENROUTER_API_KEY: "" };
  const { exitCode, stdout, stderr } = Bun.spawnSync([TENET, ...args], {
    cwd: repository.root,
    env,
    timeout: 3_000,
  });
  return { status: exitCode, output: stdout.toString() + stderr.toString() };
}

test("without a key every command stops before it can write or serve anything", () => {
  using repository = new Repository({ "src/a.ts": "1;\n" });
  for (const args of [
    [],
    ["--all"],
    ["reply", "- 1 is fine\n- 2 is fixed"],
    ["init"],
    ["rules"],
    ["eval", "names"],
    ["serve"],
  ]) {
    const { status, output } = tenet(repository, ...args);
    expect(status).toBe(2);
    expect(output).toContain("OPENROUTER_API_KEY");
  }
  expect(existsSync(join(repository.root, ".contracts"))).toBe(false);
  expect(existsSync(join(repository.root, ".tenet"))).toBe(false);
});

test("help, version and argument errors are available before connecting", () => {
  using repository = new Repository(FILES);
  expect(tenet(repository, "--help").status).toBe(0);
  expect(tenet(repository, "--version").status).toBe(0);
  expect(tenet(repository, "--all", "--base", "main").output).toContain("--base");
});

test("a change that no contract governs is not called good", async () => {
  using repository = new Repository({ "docs/a.md": "Hello.\n", ".contracts/names.md": contract("Names") });
  repository.write({ "docs/a.md": "Hello there.\n" });
  const { report } = await repository.check({});
  expect(report.status).toBe(2);
  expect(summary(report)).toContain("1 uncovered");
});

test("the summary distinguishes a new merge base when a reply reviews the same tree", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "first();\n" });
  repository.commit("first edit");
  repository.write({ "src/a.ts": "second();\n" });
  const scope = { paths: ["src"] };
  const before = await repository.check({}, scope);
  repository.git("branch", "-f", "main", "HEAD");
  const after = await repository.check({}, { ...scope, reply: "What changed?" });

  const parent = repository.git("rev-parse", "HEAD^").slice(0, 7);
  const head = repository.git("rev-parse", "HEAD").slice(0, 7);
  expect(summary(before.report)).toContain(`changes under src since main@${parent}`);
  expect(summary(after.report)).toContain(`changes under src since main@${head}`);
});

test("a contract that cannot be read stops the run and says what to write", () => {
  using repository = new Repository({ "src/a.ts": "1;\n" });
  function load(text: string) {
    repository.write({ ".contracts/names.md": text });
    using snapshot = freeze(repository.root);
    return loadContracts(snapshot);
  }
  expect(() => load('---\napplies: "src/**"\nseverity: high\n---\n\n# Names\n')).toThrow(
    '.contracts/names.md: "severity" is not a contract setting',
  );
  expect(() => load("---\napplies: **/*.ts\n---\n\n# Names\n")).toThrow("needs quotes");
});

test("looking up a renamed file includes the rules from both paths", () => {
  using repository = new Repository({
    ...FILES,
    ".contracts/destination.md": contract("Destination").replace("src/**", "lib/**"),
  });
  repository.write({ "src/a.ts": null, "lib/a.ts": FILES["src/a.ts"] });
  using snapshot = freeze(repository.root);
  for (const paths of [["lib/a.ts"], ["src/a.ts"], ["lib"], ["src/a.ts", "lib/a.ts"]]) {
    const list = rulesForPaths(snapshot, paths, snapshot.root);
    expect(list).toContain("src/a.ts → lib/a.ts");
    expect(list).toContain(".contracts/destination.md");
    expect(list).toContain(".contracts/names.md");
    expect(list).not.toContain("## Bad");
  }
  const planned = rulesForPaths(snapshot, ["lib/planned.ts"], join(snapshot.root, "lib"));
  expect(planned).toBe("Destination\n  ../.contracts/destination.md");
});

test("the starter contracts load without Tenet's own module map", () => {
  using repository = new Repository({ "src/a.ts": "1;\n" });
  for (const [name, rule] of Object.entries(startingContracts()))
    repository.write({ [`.contracts/${name}.md`]: rule });
  using snapshot = freeze(repository.root);
  const rules = loadContracts(snapshot);
  expect(rules).toHaveLength(6);
  expect(rules.map((rule) => rule.text).join("\n")).not.toContain("src/coordinator.ts");
});

test("an oversized diagnosis stays complete in the full report while the terminal shows its index", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "first();\n", "src/b.ts": "second();\n" });
  const failure = {
    stands: true,
    why: "Both callers ignore errors.",
    goesWrong: "The request failed. ".repeat(400),
    doneWhen: "Report failed requests.",
  };
  const { report } = await repository.check({
    review: () => ({ problems: [problem("src/a.ts", "first();"), problem("src/b.ts", "second();")] }),
    check: () => [
      "verdict",
      {
        findings: [
          { ...failure, number: 1 },
          { ...failure, number: 2, title: "Second problem" },
        ],
      },
    ],
  });
  using snapshot = freeze(repository.root);
  const page = issuePage({ ...report, plan: { ...report.plan, snapshot } });
  expect(page.text).toContain("1. names · src/a.ts");
  expect(page.full).toContain("1. names\n");
  expect(page.text).toMatch(/2\. Second problem.*src\/b.ts/);
  expect(page.text).not.toContain("Report failed requests.");
  expect(page.full?.match(/Report failed requests\./g)).toHaveLength(2);
  expect(page.text.length).toBeLessThanOrEqual(7_000);
});

test("reverting the last edit closes its issue without recording a verified fix", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "first();\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "first();")] }) });
  repository.write(FILES);
  const { report } = await repository.check({});
  expect(report.status).toBe(2);
  expect(report.closed).toMatchObject([{ path: "src/a.ts", note: "its file is no longer in the change" }]);
  expect(report.fixed).toEqual([]);
});

test("a reply preserves the last paths and comparison, and rejects unreadable paths", () => {
  using repository = new Repository(FILES);
  const folder = tenetFolder(repository.root);
  const last = branchReview(folder, "change");
  for (const base of [EVERYTHING, "HEAD~1"]) {
    last.remember({ base, paths: ["src/a.ts"] }, base);
    expect(branchReview(folder, "change").resume()).toEqual({ base, comparison: base, paths: ["src/a.ts"] });
  }
  const name = readdirSync(join(folder, "history")).find((file) => file.startsWith("scope-"));
  repository.write({
    [".tenet/history/" + name]: JSON.stringify({ paths: [null], comparison: EVERYTHING }),
  });
  expect(() => last.resume()).toThrow("Run tenet first.");
});

test("replies belong to exactly one branch and comparison", () => {
  using repository = new Repository(FILES);
  const folder = tenetFolder(repository.root);
  const diff = { paths: [] };
  const all = { paths: [], base: EVERYTHING };
  for (const [branch, scope, other] of [
    ["fix/ui", diff, "fix_ui"],
    ["fix", all, "fix@all"],
  ] as const) {
    const review = branchReview(folder, branch);
    const { memory } = review.history(scope);
    memory.talk.push({ author: "Keep this exception", coordinator: "OK" });
    memory.save();
    expect(branchReview(folder, branch).history(scope).memory.talk).toEqual(memory.talk);
    expect(branchReview(folder, other).history(diff).memory.talk).toEqual([]);
    expect(review.history({ paths: [], base: "main" }).memory.talk).toEqual([]);
  }
});

test("upgrading preserves open issues and replies only for identifiable histories", () => {
  using repository = new Repository(FILES);
  const folder = tenetFolder(repository.root);
  const finding = {
    ...problem("src/a.ts", "first"),
    contract: "names",
    rule: "wording",
    state: "open" as const,
    number: 7,
  };
  const scope = { paths: ["src"], comparison: "main" };
  const legacy = JSON.stringify({ findings: [finding] });
  for (const [branch, base, name] of [
    ["main", undefined, "main"],
    ["release/api", "HEAD~1", digest("release/api", "HEAD~1", false)],
  ] as const) {
    const prior = { ...scope, ...(base && { base }) };
    repository.write({
      [`.tenet/scope-${digest(branch)}.json`]: JSON.stringify(prior),
      [`.tenet/${name}.json`]: legacy,
    });
    const review = branchReview(folder, branch);
    expect(review.resume()).toEqual(prior);
    expect(review.history(review.resume()).memory.findings).toEqual([finding]);
    review.remember(prior, "main");
    const { memory: first } = review.history(prior);
    expect(first.findings).toEqual([finding]);
    first.findings[0]!.state = "fixed";
    first.save();
    expect(review.history(prior).memory.findings[0]).toMatchObject({ number: 7, state: "fixed" });
  }
  repository.write({ ".tenet/fix_ui.json": legacy, ".tenet/fix@all.json": legacy });
  for (const branch of ["fix/ui", "fix_ui", "fix@all"]) {
    repository.write({ [`.tenet/scope-${digest(branch)}.json`]: JSON.stringify(scope) });
    const review = branchReview(folder, branch);
    const { memory, warning } = review.history(scope);
    expect(memory.findings).toEqual([]);
    expect(warning).toContain(branch === "fix@all" ? "fix@all.json" : "fix_ui.json");
    expect(() => review.resume()).toThrow(warning!);
    memory.save();
    review.remember(scope, "main");
    expect(review.history(scope).warning).toBe(warning);
    expect(review.history(review.resume()).warning).toBe(warning);
  }
  repository.write({ ".tenet/fix_ui.json": JSON.stringify({ findings: [{ ...finding, state: "fixed" }] }) });
  expect(branchReview(folder, "fix/ui").history(scope).warning).toBeUndefined();
  expect(branchReview(folder, "fix").history({ ...scope, base: EVERYTHING }).memory.findings).toEqual([]);
});

test("a possible move beyond a focused review needs confirmation on the whole change", async () => {
  using repository = new Repository({
    ...FILES,
    ".contracts/names.md": contract("Names").replace("src/**", "**/*.ts"),
  });
  repository.write({ "src/new.ts": "sendTwice();\n", "src/a.ts": "send();\n" });
  const scope = { paths: ["src"] };
  await repository.check({ review: () => ({ problems: [problem("src/new.ts", "sendTwice();")] }) }, scope);
  repository.write({ "src/new.ts": null, "lib/moved.ts": "sendTwice();\n" });
  const { report } = await repository.check({}, scope);
  expect(report.status).toBe(2);
  expect(summary(report)).toContain("under src since main");
  expect(summary(report)).toContain("1 file");
  expect(report.unfinished).toMatchObject([{ wholeChange: true }]);
  const current = await repository.check({
    review: () => ({
      problems: [{ ...problem("lib/moved.ts", "sendTwice();"), earlier: 1, why: "Only moved." }],
    }),
  });
  expect(current.report.status).toBe(1);
  expect(summary(current.report)).toContain("whole change since main");
  expect(current.report.open[0]?.findings[0]?.issue).toBe(1);
});
