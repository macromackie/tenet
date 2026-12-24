import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { build } from "../build.ts";
import { lock, tenetFolder } from "../src/memory.ts";
import { contract, FILES, problem, Repository } from "./fixture.ts";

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

test("the summary names the requested scope and counts only those files", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.write({ "src/a.ts": "const total = 1;\n", "src/b.ts": "2;\n3;\n" });
  expect(tenet(repository).output).toContain("2 files");
  expect(tenet(repository, "src/a.ts").output).toContain(
    "Changes under src/a.ts · since main · 1 question unfinished · subagent review · 1 file",
  );
});

test("without a key a run still counts the change, and leaves the questions for a subagent", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.write({ "src/a.ts": "const total = 1;\n" });
  const { status, output } = tenet(repository);
  expect(output).toContain("Left to answer: 1 question");
  expect(output).toContain("Then run tenet.");
  expect(status).toBe(1);
  expect(tenet(repository, "reply", "- 1 is fine\n- 2 is fixed").output).not.toContain("Unknown option");
});

test("a repository without a commit is all new", () => {
  using repository = new Repository({ "src/a.ts": "1;\n", ".contracts/names.md": contract("Names") });
  repository.git("checkout", "-q", "--orphan", "new");
  expect(tenet(repository).output).toContain("2 files");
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
  expect(output).toContain("Every file has a home");
  expect(output).not.toContain("| Module |");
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

function answer(repository: Repository, problems: unknown[]) {
  const questions = readFileSync(join(repository.root, ".tenet/questions.md"), "utf8");
  const entries = [...questions.matchAll(/^# Question (\w+) \((\w+)\)/gm)].map(([, id, role]) => [
    id,
    role === "compare" ? { clashes: [] } : { problems },
  ]);
  repository.write({ ".tenet/answers.json": JSON.stringify(Object.fromEntries(entries)) });
}

test("a reply continues the last whole-file review even on a clean branch", () => {
  using repository = new Repository(FILES);
  const review = () => tenet(repository, "--all", "src/a.ts");
  review();
  answer(repository, [problem("src/a.ts", "export const first = 1;")]);
  expect(review().status).toBe(1);
  const reply = tenet(repository, "reply", "1 is a position");
  expect(reply.status).toBe(1);
  expect(readFileSync(join(repository.root, ".tenet/questions.md"), "utf8")).toContain("a position");
});

test("a narrower run leaves other findings open without failing on them", () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "one();\n", "src/b.ts": "two();\n" });
  tenet(repository);
  answer(repository, [problem("src/b.ts", "two();")]);
  expect(tenet(repository).status).toBe(1);
  tenet(repository, "src/a.ts");
  answer(repository, []);
  expect(tenet(repository, "src/a.ts").status).toBe(0);
  expect(tenet(repository).output).toContain("two();");
});

test("a reply cannot silently change paths when the saved review is malformed", () => {
  using repository = new Repository(FILES);
  tenet(repository, "--all", "src/a.ts");
  const name = readdirSync(tenetFolder(repository.root)).find((file) => file.startsWith("scope-"));
  repository.write({
    [".tenet/" + name]: JSON.stringify({ paths: [null], handoff: true, comparison: "everything" }),
  });
  const { status, output } = tenet(repository, "reply", "What would settle 1?");
  expect(status).toBe(2);
  expect(output).toContain("Run tenet first.");
});

test("a reply keeps an explicit comparison even after committing the edit", () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 2;\n" });
  repository.commit("Use x");
  const review = () => tenet(repository, "--base", "HEAD~1", "src/a.ts");
  review();
  answer(repository, [problem("src/a.ts", "export const x = 2;")]);
  expect(review().output).toContain("After editing, run tenet --base 'HEAD~1' src/a.ts.");
  const reply = tenet(repository, "reply", "1 is a coordinate");
  expect(reply.status).toBe(1);
  expect(reply.output).toContain("since HEAD~1");
});

test("the rules list explains unmatched patterns once", () => {
  using repository = new Repository({
    ".contracts/names.md": contract("Names"),
    ".contracts/sizes.md": contract("Sizes"),
  });
  const { output } = tenet(repository, "rules");
  expect(output).toContain("No files match names, sizes.");
  expect(output.match(/Check the "applies"/g)).toHaveLength(1);
});

test("a finding that moves outside a selected folder stays open for the whole review", () => {
  using repository = new Repository(FILES);
  repository.write({
    "src/new.ts": "sendTwice();\n",
    "src/a.ts": "send();\n",
    ".contracts/names.md": contract("Names").replace("src/**", "**/*.ts"),
  });
  const review = () => tenet(repository, "src");
  review();
  answer(repository, [problem("src/new.ts", "sendTwice();")]);
  expect(review().status).toBe(1);
  repository.write({ "src/new.ts": null, "lib/moved.ts": "sendTwice();\n" });
  const narrowed = review();
  expect(narrowed.output).toContain("Issue 1 moved to lib/moved.ts, outside this review. It remains open.");
  answer(repository, []);
  expect(review().status).toBe(0);
  expect(tenet(repository).output).toContain("sendTwice();");
});
