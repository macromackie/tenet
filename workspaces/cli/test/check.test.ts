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

test("distant leftovers show both neighborhoods once and leave the gap available to read", async () => {
  const path = "src/write.ts";
  using repository = new Repository({
    "src/read.ts": "read(legacy_plan);\n",
    [path]:
      "save(legacy_plan);\nnearBoth();\ncopy(legacy_plan);\n" +
      "unrelated();\n".repeat(4996) +
      "insideGap();\n" +
      "unrelated();\n".repeat(4998) +
      "nearLast();\nfinish(legacy_plan);\n",
    ".contracts/leftovers.md": contract("Nothing is left behind"),
  });
  repository.write({ "src/read.ts": "read(plan);\n" });
  const turns: string[] = [];
  await repository.check({
    review(text, time) {
      turns.push(text);
      if (time === 1) return ["read", { path, from: 5000 }];
      return { problems: [] };
    },
  });
  expect(turns[0]?.match(/nearBoth/g)).toHaveLength(1);
  expect(turns[0]).toContain("9999 nearLast");
  expect(turns[0]).not.toContain("insideGap");
  expect(turns[1]).toContain("5000 insideGap");
});

test("long lines across leftover files share one preview budget", async () => {
  const header = ("// " + "x".repeat(600) + "\n").repeat(16);
  using repository = new Repository({
    "src/read.ts": "read(legacy_plan);\n",
    "src/a.ts": header + "save(legacy_plan);\n",
    "src/b.ts": header + "copy(legacy_plan);\n",
    "src/c.ts": header + "finish(legacy_plan);\n",
    ".contracts/leftovers.md": contract("Nothing is left behind"),
  });
  repository.write({ "src/read.ts": "read(plan);\n" });
  let prompt = "";
  await repository.check({
    review(text) {
      prompt = text;
      return { problems: [] };
    },
  });
  expect(prompt).toContain("src/c.ts:17");
  expect(prompt.match(/x{100}/g)?.length).toBeLessThanOrEqual(120);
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

function sharedIssue(repository: Repository) {
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  return repository.check({
    review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }),
    arrange: () => ({
      groups: [{ numbers: [1, 2], problem: "x says nothing.", doneWhen: "Give it a full name." }],
    }),
  });
}

test("retrying an interrupted reply still answers the entire issue", async () => {
  using repository = new Repository({ ...FILES, ".contracts/words.md": contract("Words are whole") });
  await sharedIssue(repository);
  const reason = "x is a coordinate.";
  const reply = "1 is fine. " + reason;
  await repository.check({ hear: () => new Promise(() => {}) }, { reply, stopAfter: 700 });
  const { report } = await repository.check(
    { hear: () => ({ reasons: [{ number: 1, reason }], answer: "" }) },
    { reply },
  );
  expect(report.accepted.map((f) => f.contract).sort()).toEqual(["names", "words"]);
});

test("an incomplete check of a reply names every issue still waiting for a decision", async () => {
  using repository = new Repository(FILES);
  const path = "src/a.ts";
  repository.write({ [path]: "x();\ny();\n" });
  await repository.check({ review: () => ({ problems: [problem(path, "x();"), problem(path, "y();")] }) });
  const reason = "Both names are coordinates.";
  const { report } = await repository.check(
    {
      hear: () => ({ reasons: [1, 2].map((number) => ({ number, reason })), answer: "" }),
      check: () => ["verdict", { findings: [{ number: 2, stands: false, why: "y is the axis." }] }],
    },
    { reply: reason },
  );
  expect(report.open).toHaveLength(2);
  expect(report.accepted).toEqual([]);
  expect(report.unfinished[0]?.why).toContain("issue 1");
  expect(report.unfinished[0]?.why).toContain("issue 2");
});

test("an invented exception leaves the public issue open for the author's reply", async () => {
  using repository = new Repository({ ...FILES, ".contracts/words.md": contract("Words are whole") });
  const { memory } = await sharedIssue(repository);
  const line = "export const x = 2;";
  repository.write({ "src/a.ts": line + "\n" });
  const number = (text: string) =>
    memory.findings.find((f) => f.contract === (text.includes("# Names say") ? "names" : "words"))!.number;
  const reason = "x is the coordinate.";
  const hear = () => ({ reasons: [{ number: 1, reason }], answer: "" });
  const pending = await repository.check(
    {
      hear,
      review: (text) => ({
        problems: [],
        earlier: [{ number: number(text), decision: "accepted", why: "Already allowed." }],
      }),
    },
    { reply: reason },
  );
  expect(pending.report.unfinished).toHaveLength(2);
  for (const failure of pending.report.unfinished) expect(failure.why).toContain("issue 1");
  expect(pending.report.open).toMatchObject([{ findings: [{ issue: 1 }, { issue: 1 }] }]);
  expect(pending.report.accepted).toEqual([]);
  const retried = await repository.check(
    {
      hear,
      review: (text) => ({
        problems: [{ ...problem("src/a.ts", line), earlier: number(text), why: "The name is unchanged." }],
      }),
    },
    { reply: reason },
  );
  expect(retried.report.accepted.map((f) => f.contract).sort()).toEqual(["names", "words"]);
});

for (const first of ["reply", "review"]) {
  test(`a shared issue's reply reaches only the remaining finding with current evidence (${first} first)`, async () => {
    using repository = new Repository({ ...FILES, ".contracts/words.md": contract("Words are whole") });
    const path = "src/a.ts";
    const { memory } = await sharedIssue(repository);
    const number = (id: string) => memory.findings.find((f) => f.contract === id)!.number;
    const line = "export const xPos = 1;";
    repository.write({ [path]: line + "\n" });
    const reason = "Pos is standard in the graphics API.";
    const current = "The new name abbreviates position.";
    const ready = Promise.withResolvers<void>();
    const { report } = await repository.check(
      {
        async hear() {
          if (first === "reply") ready.resolve();
          else await ready.promise;
          return { reasons: [{ number: 1, reason }], answer: "" };
        },
        async review(text) {
          if (first === "reply") await ready.promise;
          if (text.includes("# Names say"))
            return {
              problems: [],
              earlier: [{ number: number("names"), decision: "fixed", why: "It names the axis." }],
            };
          return {
            problems: [{ ...problem(path, line), earlier: number("words"), why: "Same coordinate." }],
          };
        },
        check(text) {
          if (text.includes(reason)) return { stands: !text.includes(current) };
          ready.resolve();
          return { stands: true, goesWrong: current };
        },
      },
      { reply: `1 is fine. ${reason}` },
    );
    expect(report.closed).toMatchObject([{ contract: "names" }]);
    expect(report.heard?.judged.map(({ finding }) => finding.contract)).toEqual(["words"]);
    expect(report.accepted).toMatchObject([{ contract: "words", quote: line }]);
  });
}
