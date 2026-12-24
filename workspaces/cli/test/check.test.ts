// Which questions a run asks, and what it does when an answer is late or missing.
import { expect, test } from "bun:test";
import { contract, FILES, problem, Repository } from "./fixture.ts";

test("an answer is used again only while everything the reviewer looked at stays the same", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const looks = {
    review: (_transcript: string, time: number) =>
      time === 1 ? ["read", { path: "src/b.ts" }] : { problems: [] },
  };
  await repository.check(looks);
  expect((await repository.check(looks)).asked).toEqual([]);
  // The change is compared with the main branch, so this moves what the reviewer read and not the change.
  repository.moveMain({ "src/b.ts": "export const second = 3;\n" });
  expect((await repository.check(looks)).asked).toContain("review");
});

test("a reviewer knows when it must fetch evidence omitted from a large file", async () => {
  const path = "src/mail.ts";
  const header = "// Provider already retries twice.\n" + "// delivery details\n".repeat(3000);
  using repository = new Repository({ [path]: header + "send();\n", ".contracts/mail.md": contract("Mail") });
  repository.write({ [path]: header + "retry(send, 3);\n" });
  const seen: boolean[] = [];
  await repository.check({
    review(transcript) {
      seen.push(transcript.includes("// Provider already retries twice."));
      if (seen.length === 1 && transcript.includes("Excerpts")) return ["read", { path }];
      return { problems: [] };
    },
  });
  expect(seen).toEqual([false, true]);
});

test("a reviewer is shown the code around a leftover, and asked again when that code changes", async () => {
  using repository = new Repository({
    "src/read.ts": "export const plan = (user) => user.legacy_plan;\n",
    "src/write.ts": "export const save = (user) => ({ legacy_plan: user.plan });\nexport const beside = 1;\n",
    ".contracts/leftovers.md": contract("Nothing is left behind"),
  });
  repository.write({ "src/read.ts": "export const plan = (user) => user.plan;\n" });
  const shown: boolean[] = [];
  const review = (transcript: string) => {
    shown.push(transcript.includes("export const beside"));
    return { problems: [] };
  };
  await repository.check({ review });
  expect(shown).toEqual([true]);
  expect((await repository.check({ review })).asked).toEqual([]);
  repository.moveMain({
    "src/write.ts": "export const save = (user) => ({ legacy_plan: user.plan });\nexport const beside = 2;\n",
  });
  expect((await repository.check({ review })).asked).toEqual(["review"]);
});

test("a run that is cut short says so, and the next one keeps the answers it already had", async () => {
  using repository = new Repository({ ...FILES, ".contracts/sizes.md": contract("Files are small") });
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const stuck = await repository.check(
    { review: (text) => (text.includes("# Files are small") ? new Promise(() => {}) : { problems: [] }) },
    { stopAfter: 700 },
  );
  expect(stuck.report.unfinished.map(({ name }) => name)).toEqual(["sizes"]);
  const { report, asked } = await repository.check({});
  expect(report.unfinished).toEqual([]);
  expect(asked.filter((role) => role === "review")).toHaveLength(1);
});

test("a run that was cut short is not continued on other code", async () => {
  using repository = new Repository({ ...FILES, ".contracts/sizes.md": contract("Files are small") });
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const looks = (text: string, time: number) =>
    text.includes("# Files are small")
      ? new Promise(() => {})
      : time < 3
        ? ["read", { path: "src/b.ts" }]
        : { problems: [] };
  await repository.check({ review: looks }, { stopAfter: 1_500 });
  repository.moveMain({ "src/b.ts": "export const second = 3;\n" });
  expect((await repository.check({})).asked).toEqual(["review", "review"]);
});

test("a claim that was still being checked when the run was cut short is checked by the next one", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\nexport const y = 2;\n" });
  await repository.check(
    {
      review: () => ({
        problems: [problem("src/a.ts", "export const x = 1;"), problem("src/a.ts", "export const y = 2;")],
      }),
      check: (text) => (text.includes("const y = 2; is wrong") ? new Promise(() => {}) : undefined),
    },
    { stopAfter: 1_500 },
  );
  const next = await repository.check({});
  expect(next.asked).not.toContain("review");
  expect(next.memory.findings).toMatchObject([{ state: "open" }, { state: "open" }]);
});

test("a reviewer that failed is asked again by the next run", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const down = { review: () => Promise.reject(new Error("The provider is down.")) };
  expect((await repository.check(down)).report.unfinished).toEqual([
    { name: "names", why: "The provider is down." },
  ]);
  const { report, asked } = await repository.check({});
  expect(asked).toEqual(["review"]);
  expect(report.unfinished).toEqual([]);
});

test("a question that gets no quick answer is asked a second time", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const review = (_: string, time: number) => (time === 1 ? new Promise(() => {}) : { problems: [] });
  const { report, asked } = await repository.check({ review });
  expect(asked).toEqual(["review", "review"]);
  expect(report.unfinished).toEqual([]);
}, 10_000);

test("a question that a host refuses is asked again at once", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const review = (_: string, time: number) =>
    time === 1 ? Promise.reject(new Error("400: this host cannot do that")) : { problems: [] };
  const { report, asked } = await repository.check({ review });
  expect(asked).toEqual(["review", "review"]);
  expect(report.unfinished).toEqual([]);
});

test("contracts are compared when the change touches them, once for each wording, and never otherwise", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  expect((await repository.check({})).asked).not.toContain("compare");

  repository.write({ ".contracts/words.md": contract("Names are short") });
  const clash = { contracts: ["names", "words"], problem: "A short name says little." };
  let shown = "";
  const { report } = await repository.check({ compare: (text) => ((shown = text), { clashes: [clash] }) });
  expect(report.clashes).toEqual([clash]);
  expect(shown).toContain("Names are short");
  // Rules for different folders cannot clash, so whoever compares them has to know which files each is for.
  expect(shown).toContain("for the files src/**");
  expect(shown).not.toContain("## Bad");
  const again = await repository.check({});
  expect(again.asked).toEqual([]);
  expect(again.report.clashes).toEqual([clash]);
});

test("a change to evidence seen only by the checker invalidates a dismissal", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "send();\n" });
  const model = {
    review: () => ({ problems: [problem("src/a.ts", "send();")] }),
    check: (text: string, time: number) =>
      time === 1
        ? ["read", { path: "src/b.ts" }]
        : { stands: text.includes("retries = 3"), goesWrong: "The queue can send a duplicate." },
  };
  expect((await repository.check(model)).report.open).toHaveLength(0);
  repository.moveMain({ "src/b.ts": "export const retries = 3;\n" });
  const { report } = await repository.check(model);
  expect(report.open.map((item) => item.problem)).toEqual(["The queue can send a duplicate."]);
});
