import { expect, test } from "bun:test";
import { loadContracts } from "../src/contracts.ts";
import { tryOut } from "../src/eval.ts";
import { freeze } from "../src/git.ts";
import { tenetFolder } from "../src/memory.ts";
import { answering, contract, problem, Repository } from "./fixture.ts";

const SLOPPY = "export const sloppy = 1;";

/** Main has a change that did harm and a later one that did not. The branch adds a contract. */
function history() {
  const repository = new Repository({
    "src/a.ts": "export const first = 1;\n",
    ".contracts/names.md": contract("Names say what a thing is"),
  });
  repository.git("checkout", "-q", "main");
  repository.write({ "src/a.ts": `${SLOPPY}\n` });
  repository.commit("harm");
  repository.write({ "src/b.ts": "export const second = 2;\n" });
  repository.commit("no harm");
  repository.git("checkout", "-q", "-B", "change");
  repository.write({ ".contracts/care.md": contract("Nothing is sloppy") });
  return repository;
}

/** Finds the harm, but only with the words that say what to look for. */
const review = (transcript: string) => ({
  problems:
    transcript.includes("Nothing is sloppy") && transcript.includes(SLOPPY)
      ? [problem("src/a.ts", SLOPPY)]
      : [],
});

async function evaluate(repository: Repository, model: Parameters<typeof answering>[0], stopAfter = 20_000) {
  using snapshot = freeze(repository.root);
  const contracts = loadContracts(snapshot);
  const [care, names] = ["care", "names"].map((name) => contracts.find(({ id }) => id === name)!);
  const trial = {
    snapshot,
    folder: tenetFolder(repository.root),
    contract: care!,
    old: undefined,
    others: [names!],
  };
  const { provider, asked } = answering(model);
  const tried = await tryOut(trial, { on: "HEAD~1", stopAt: performance.now() + stopAfter, provider });
  return { ...tried, asked };
}
const together = {
  arrange: () => ({ groups: [{ numbers: [1, 2, 3], problem: "It is sloppy.", doneWhen: "It is not." }] }),
};

test("eval says what a contract finds that nobody finds without it, and what it says about other changes", async () => {
  using repository = history();
  const { named, seen, unfinished, misread } = await evaluate(repository, { review, ...together });
  expect(named?.caught.map(({ now, before }) => [now, before])).toEqual([[3, 0]]);
  expect(seen.map(({ title, findings }) => [title, findings.length])).toEqual([["no harm", 0]]);
  expect(misread).toEqual([]);
  expect((await evaluate(repository, { review, ...together })).asked).toEqual([]);
  expect(unfinished).toEqual([]);
});

test("other words for a contract are asked about afresh, and the other contracts are not asked again", async () => {
  using repository = history();
  await evaluate(repository, { review, ...together });
  repository.write({ ".contracts/care.md": contract("Nothing is careless") });
  const { named, asked } = await evaluate(repository, { review });
  expect(named?.caught).toEqual([]);
  expect(asked.filter((role) => role === "review")).toHaveLength(4);
});

test("a change that was not read to the end is named, and is not shown as one without problems", async () => {
  using repository = history();
  const stuck = async (transcript: string) =>
    transcript.includes(SLOPPY) && transcript.includes("Names say")
      ? await new Promise(() => {})
      : review(transcript);
  const { named, unfinished } = await evaluate(repository, { review: stuck }, 2_000);
  expect(named).toBeUndefined();
  expect(unfinished.map(({ name }) => name)).toEqual(["HEAD~1"]);
});

test("an example that does not show what it should is reported with its place on the page", async () => {
  using repository = history();
  const examples = () => ({ examples: [{ number: 1, breaks: false, why: "Nothing rules it out." }] });
  const { misread } = await evaluate(repository, { review, examples });
  expect(misread).toMatchObject([{ name: 'Example 1 under "Bad"', why: "Nothing rules it out." }]);
});
