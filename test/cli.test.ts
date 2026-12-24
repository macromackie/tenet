import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { build } from "../build.ts";
import { lock, tenetFolder } from "../src/memory.ts";
import { contract, Repository } from "./fixture.ts";

/** The compiled file, because that is what people run, and compiling changes how files and threads are found. */
const TENET = await build();
function tenet(repository: Repository, ...args: string[]) {
  const env = { ...process.env, OPENROUTER_API_KEY: "" };
  const { exitCode, stdout, stderr } = Bun.spawnSync([TENET, ...args], { cwd: repository.root, env });
  return { status: exitCode, output: stdout.toString() + stderr.toString() };
}

test("a change that no contract governs is not called good", () => {
  using repository = new Repository({ "docs/a.md": "Hello.\n", ".contracts/names.md": contract("Names") });
  repository.write({ "docs/a.md": "Hello there.\n" });
  const { status, output } = tenet(repository);
  expect(output).toContain("No contract governs this change");
  expect(status).toBe(2);
});

test("contracts for the first Tenet are not taken for contracts that were kept", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/001-names/CONTRACT.md": "# Names\n" });
  repository.write({ "src/a.ts": "2;\n" });
  const unread = ".contracts/001-names/CONTRACT.md is for the first Tenet";
  expect(tenet(repository, "rules").output).toContain(unread);
  expect(tenet(repository).output).toContain(unread);
});

test("a contract that the change moves away or switches off is named, like one it deletes", () => {
  using repository = new Repository({
    ".contracts/moved.md": contract("Moved"),
    ".contracts/off.md": contract("Switched off"),
    ".contracts/gone.md": contract("Deleted"),
  });
  repository.write({ ".contracts/off.md": "# Switched off\n", ".contracts/gone.md": null });
  repository.git("mv", ".contracts/moved.md", "moved.md");
  const { output } = tenet(repository);
  for (const name of ["moved", "off", "gone"])
    expect(output).toContain(`This change removes the contract .contracts/${name}.md`);
});

test("the numbers are about the files that were asked for", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.write({ "src/a.ts": "const total = 1;\n", "src/b.ts": "2;\n3;\n" });
  expect(tenet(repository).output).toContain("+3 -1 lines");
  expect(tenet(repository, "src/a.ts").output).toContain("+1 -1 lines");
});

test("without a key a run still counts the change, and leaves the questions for a subagent", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.write({ "src/a.ts": "const total = 1;\n" });
  const { status, output } = tenet(repository);
  expect(output).toContain("Left to answer: 1 question");
  expect(output).toMatch(/\+1 -1 lines, 0 copied/);
  expect(status).toBe(1);
  expect(tenet(repository, "reply", "- 1 is fine\n- 2 is fixed").output).not.toContain("Unknown option");
});

test("a repository without a commit is all new", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.git("checkout", "-q", "--orphan", "new");
  expect(tenet(repository).output).toContain("2 files, 1 contract applies");
});

test("a contract that cannot be read stops the run and says what to write", () => {
  using repository = new Repository({ "src/a.ts": "1;\n" });
  repository.write({ ".contracts/names.md": `---\napplies: "src/**"\nseverity: high\n---\n\n# Names\n` });
  const { status, output } = tenet(repository);
  expect(output).toContain(`.contracts/names.md: "severity" is not a contract setting`);
  expect(status).toBe(2);
  repository.write({ ".contracts/names.md": `---\napplies: **/*.ts\n---\n\n# Names\n` });
  expect(tenet(repository).output).toContain("needs quotes");
});

test("a rule that nobody would check, and a path that is not there, are not passed over in silence", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.write({ ".contracts/words.md": "# Words are whole\n\n## Bad\n\nwrd\n" });
  expect(tenet(repository).output).toContain(".contracts/words.md is not a contract yet");
  const { status, output } = tenet(repository, "src/b.ts");
  expect(output).toContain(`no file, folder or command called "src/b.ts"`);
  expect(status).toBe(2);
});

test("init adds six contracts that load, and keeps the ones already there", () => {
  using repository = new Repository({ "src/a.ts": "1;\n" });
  repository.write({ ".contracts/one-way-to-do-each-job.md": contract("Mine") });
  tenet(repository, "init");
  const added = readdirSync(join(repository.root, ".contracts"));
  expect(added).toHaveLength(6);
  const own = readFileSync(join(repository.root, ".contracts/one-way-to-do-each-job.md"), "utf8");
  expect(own).toContain("# Mine");
  const { output } = tenet(repository, "rules", "src/a.ts");
  expect(output).toContain("`src/example`");
  expect(output).not.toContain("src/coordinator.ts");
  expect(existsSync(join(repository.root, ".tenet"))).toBe(false);
});

test("a second run in the same repository waits for the first", async () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.write({ "src/a.ts": "const total = 1;\n" });
  const env = { ...process.env, OPENROUTER_API_KEY: "" };
  const waiting = async () => {
    using _oneAtATime = lock(join(tenetFolder(repository.root), "lock"));
    const run = Bun.spawn([TENET], { cwd: repository.root, env, stdout: "ignore" });
    await Bun.sleep(300);
    Bun.gc(true);
    await Bun.sleep(700);
    expect(run.exitCode).toBeNull();
    return run;
  };
  expect(await (await waiting()).exited).toBe(1);
});

test("eval says which contracts there are, and that it needs a key", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  expect(tenet(repository, "eval", "name").output).toContain("There is no contract called name");
  const { status, output } = tenet(repository, "eval", "names");
  expect(output).toContain("OPENROUTER_API_KEY");
  expect(status).toBe(2);
});
