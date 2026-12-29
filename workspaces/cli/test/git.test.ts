import { chmodSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { governed, loadContracts } from "../src/contracts.ts";
import { Memory, tenetFolder } from "../src/memory.ts";
import { freeze } from "../src/git.ts";
import { contract, Repository } from "./fixture.ts";

test("the change is everything since the main branch: committed, edited and new files alike", () => {
  using repository = new Repository({
    "a.ts": "1;\n",
    "b.ts": "2;\n",
    "c.ts": "3;\n",
    ".gitignore": "out\n",
  });
  repository.write({ "a.ts": "10;\n" });
  repository.commit("on the branch");
  repository.write({ "b.ts": "20;\n", 'say "hi" to\tme.ts': "4;\n", "c.ts": null, out: "ignored\n" });
  const before = repository.git("status", "--porcelain");
  using snapshot = freeze(repository.root);
  const seen = snapshot.changes.map(({ path, status }) => `${status} ${path}`).toSorted();
  expect(seen).toEqual(['added say "hi" to\tme.ts', "deleted c.ts", "edited a.ts", "edited b.ts"]);
  expect(snapshot.diffs(0).get('say "hi" to\tme.ts')).toContain("+4;");
  repository.write({ "b.ts": "later\n" });
  expect(snapshot.read("b.ts")).toBe("20;\n");
  repository.write({ "b.ts": "20;\n" });
  expect(repository.git("status", "--porcelain")).toBe(before);
});

test("directories and missing paths never shift file contents onto another path", () => {
  using repository = new Repository({ "README.md": "Start here" });
  const files = { "src/a.ts": "first", "src/b.ts": "second" };
  repository.write(files);
  using snapshot = freeze(repository.root);
  expect(Object.fromEntries(snapshot.readAll(["missing", "src", ...Object.keys(files)]))).toEqual(files);
  expect(snapshot.read("src")).toBeUndefined();
  expect(snapshot.read("src/b.ts")).toBe("second");
});

test("a rewrite and a mode change both count as edits since the last review", () => {
  using repository = new Repository({ "run.sh": "echo one\n" });
  repository.git("config", "core.filemode", "true");
  const memory = new Memory(tenetFolder(repository.root), "change");
  repository.write({ "run.sh": "echo two\n" });
  using first = freeze(repository.root);
  memory.remember(first, []);
  repository.write({ "run.sh": "echo six\n" });
  using second = freeze(repository.root);
  expect(memory.since(second, [])).toBe("run.sh");
  expect(memory.since(second, ["run.sh"])).toBe("");
  memory.remember(second, []);
  chmodSync(join(repository.root, "run.sh"), 0o755);
  using executable = freeze(repository.root);
  expect(memory.since(executable, [])).toBe("run.sh");
  memory.remember(executable, []);
  expect(memory.since(executable, [])).toBe("");
});

test("the repair excerpt quotes only current lines under the selected literal path", () => {
  const path = "routes/[id].ts";
  using repository = new Repository({ "README.md": "Routes" });
  repository.write({
    [path]:
      'function oldPolicy(tag = "old\u2028privateTag") {\n  const user = current();\n  return oldKey;\n}\n',
  });
  repository.commit("first draft");
  const memory = new Memory(tenetFolder(repository.root), "change");
  using first = freeze(repository.root);
  memory.remember(first, [path]);
  repository.write({
    [path]: "function policy() {\n  const user = current();\n  return user.id;\n}\n",
    "routes/i.ts": "unrelatedRoute();\n",
  });
  using second = freeze(repository.root);
  const excerpt = memory.since(second, [path]);
  expect(excerpt).toContain("return user.id");
  expect(excerpt).not.toMatch(/oldPolicy|privateTag|oldKey|unrelatedRoute/);
});

test("an edit in the same second as the last commit is seen", () => {
  using repository = new Repository({ "a.ts": "1;\n" });
  repository.git("config", "core.trustctime", "false");
  const age = (...paths: string[]) => {
    for (const path of paths) utimesSync(join(repository.root, path), 1_000, 1_000);
  };
  age("a.ts");
  repository.git("add", "a.ts");
  repository.write({ "a.ts": "2;\n" });
  age("a.ts", ".git/index");
  using snapshot = freeze(repository.root);
  expect(snapshot.read("a.ts")).toBe("2;\n");
});

test("what a merge brings in from the main branch is not part of the change", () => {
  using repository = new Repository({ "a.ts": "1;\n", "b.ts": "2;\n" });
  repository.write({ "a.ts": "10;\n" });
  repository.commit("on the branch");
  repository.git("checkout", "-q", "main");
  repository.write({ "b.ts": "20;\n" });
  repository.commit("on main");
  repository.git("checkout", "-q", "change");
  repository.git("merge", "-q", "--no-commit", "main");
  using snapshot = freeze(repository.root);
  expect(snapshot.changes.map(({ path }) => path)).toEqual(["a.ts"]);
});

test("a moved file keeps its original contracts until restoring the source makes it a copy", () => {
  const text = Array.from({ length: 20 }, (_each, at) => `export const value${at} = ${at};\n`).join("");
  using repository = new Repository({ "src/a.ts": text, ".contracts/names.md": contract("Names") });
  repository.write({ "src/a.ts": null, "elsewhere/a.ts": text });
  using snapshot = freeze(repository.root);
  const [names] = loadContracts(snapshot);
  expect(governed(names!, snapshot.changes).map(({ path }) => path)).toEqual(["elsewhere/a.ts"]);
  const memory = new Memory(tenetFolder(repository.root), "change");
  memory.remember(snapshot, []);
  repository.write({ "src/a.ts": text });
  using copy = freeze(repository.root);
  expect(governed(names!, copy.changes)).toEqual([]);
  expect(memory.since(copy, [])).toContain("elsewhere/a.ts");
});

test("a search looks in every place it was asked to, and says so when there is no such place", async () => {
  using repository = new Repository({
    "src/a/one.ts": "limit;\n",
    "src/b/two.tsx": "limit;\n",
    "c.ts": "limit;\n",
    "d.sql": "create table fees (\n  amount integer\n);\n",
  });
  using snapshot = freeze(repository.root);
  expect(await snapshot.search("limit", "src/{a,b}/*.{ts,tsx}")).toBe(
    "src/a/one.ts:1:limit;\nsrc/b/two.tsx:1:limit;",
  );
  expect(await snapshot.search("other", "src/**")).toBe("No matches.");
  expect(await snapshot.search("amount", "*.sql")).toBe(
    "d.sql=1=create table fees (\nd.sql:2:  amount integer",
  );
  expect(await snapshot.search("limit", "lib/**")).toContain("No file matches lib/**");
});

test("a search for whole names finds exported symbols even beside a plain alternative", async () => {
  using repository = new Repository({
    "options.py": '__all__ = [\n    "Option",\n    "Optional",\n]\n',
  });
  using snapshot = freeze(repository.root);
  let result = await snapshot.search("\\bOption\\b|__all__");
  if (result.startsWith("Search failed:")) {
    expect(result).toContain("PCRE");
    result = await snapshot.search('"Option"|__all__');
  }
  expect(result).toContain('options.py:2:    "Option"');
  expect(result).not.toContain("Optional");
});
