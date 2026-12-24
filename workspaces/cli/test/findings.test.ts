// What becomes of a finding, from the first report to a fix or an accepted reason.
import { expect, test } from "bun:test";
import { freeze } from "../src/git.ts";
import { issuePage } from "../src/cli.ts";
import { contract, FILES, problem, Repository } from "./fixture.ts";

const states = ({ memory }: { memory: { findings: { state: string }[] } }) =>
  memory.findings.map(({ state }) => state);

test("a finding stays until a reviewer calls it fixed, and comes back with the code that caused it", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const found = { review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) };
  expect(states(await repository.check(found))).toEqual(["open"]);

  const again = await repository.check(found);
  expect(again.asked).not.toContain("review");
  expect(again.report.open).toHaveLength(1);

  repository.write({ "src/a.ts": "export const one = 1;\n" });
  const fixed = {
    review: () => ({ problems: [], earlier: [{ number: 1, fixed: true, why: "It has a name." }] }),
  };
  expect(states(await repository.check(fixed))).toEqual(["fixed"]);

  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const back = await repository.check({
    check: () => ({ stands: true, goesWrong: "The name hides the value." }),
  });
  expect(back.asked).toEqual(["check"]);
  expect(back.report.open[0]).toMatchObject({
    problem: "The name hides the value.",
    findings: [{ issue: 1 }],
  });
  expect(states(back)).toEqual(["open"]);
});

test("undoing the edit that a finding is about does not leave the finding open", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const one = 1;\n" });
  await repository.check({});
  repository.write({ "src/a.ts": "export const one = 1;\nexport const x = 2;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 2;")] }) });
  repository.write({ "src/a.ts": "export const one = 1;\n" });
  const fixed = {
    review: () => ({ problems: [], earlier: [{ number: 1, fixed: true, why: "It is gone." }] }),
  };
  expect(states(await repository.check(fixed))).toEqual(["fixed"]);
});

test("a new problem on a line that reads like a settled one gets a second look and its own words", async () => {
  using repository = new Repository(FILES);
  const inside = (name: string) => `const ${name} = () => {\n  return null;\n};\n`;
  const hides = (name: string) => ({
    ...problem("src/a.ts", "return null;"),
    problem: `${name} hides a failure.`,
  });
  repository.write({ "src/a.ts": inside("a") });
  await repository.check({ review: () => ({ problems: [hides("a")] }) });
  repository.write({ "src/a.ts": inside("b") });
  const earlier = [{ number: 1, fixed: true, why: "a is gone." }];
  const second = await repository.check({ review: () => ({ problems: [hides("b")], earlier }) });
  expect(second.asked).toContain("check");
  expect(second.report.open.map(({ problem: text }) => text)).toEqual(["b hides a failure."]);

  const hear = () => ({ reasons: [{ number: 2, reason: "b may fail." }], answer: "" });
  await repository.check({ hear }, { reply: "2 is fine, b may fail" });
  repository.write({ "src/a.ts": inside("b") + inside("c") });
  const third = await repository.check({ review: () => ({ problems: [hides("c")] }) });
  expect(third.report.open.map(({ problem: text }) => text)).toEqual(["c hides a failure."]);
});

test("a claim that a checker disproves never reaches the author", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const { report, memory } = await repository.check({
    review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }),
    check: () => ({ stands: false, why: "x is a coordinate here." }),
  });
  expect(report.open).toHaveLength(0);
  expect(memory.findings[0]?.note).toBe("x is a coordinate here.");
});

test("a reviewer has to quote a line of the change, and gets to correct itself", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const { report, asked } = await repository.check({
    review: (_transcript, time) => ({
      problems: [problem("src/a.ts", time === 1 ? "export let x = 1;" : "export const x = 1;")],
    }),
  });
  expect(asked.filter((role) => role === "review")).toHaveLength(2);
  expect(report.open[0]?.findings[0]?.quote).toBe("export const x = 1;");
});

test("a problem that is still misquoted after a correction is left to the checker", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const review = () => ({ problems: [problem("src/a.ts", "export let x = 1;")] });
  const { report, asked } = await repository.check({ review });
  expect(asked.filter((role) => role === "review")).toHaveLength(2);
  expect(asked).toContain("check");
  expect(report.open).toHaveLength(1);
  expect(report.unfinished).toEqual([]);
});

test("a refusal that keeps misquoting the code settles nothing", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) });
  const { report, memory } = await repository.check(
    {
      hear: () => ({ reasons: [{ number: 1, reason: "x is a coordinate" }], answer: "" }),
      check: () => ({
        stands: true,
        checked: true,
        why: "It is not.",
        contradiction: { path: "src/a.ts", quote: "const x = title;" },
      }),
      review: () => ({ problems: [], earlier: [{ number: 1, fixed: false, why: "It is still there." }] }),
    },
    { reply: "1 is fine, x is a coordinate" },
  );
  expect(memory.findings[0]?.refused).toBeUndefined();
  expect(report.unfinished.map(({ name }) => name)).toEqual(["your reason for 1"]);
});

test("evidence that is not in the repository is left out, and costs no second answer", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const found = problem("src/a.ts", "export const x = 1;");
  const evidence = { path: "../../etc/passwd", quote: "root" };
  const { report, asked } = await repository.check({
    review: () => ({ problems: [{ ...found, evidence }] }),
  });
  expect(asked.filter((role) => role === "review")).toHaveLength(1);
  expect(report.open[0]?.findings[0]).not.toHaveProperty("evidence");
});

test("a file that only moved has no changed line, and its line in the list of files can be quoted", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": null, "src/lib/a.ts": FILES["src/a.ts"] });
  const moved = "renamed src/a.ts -> src/lib/a.ts (+0 -0)";
  const { report } = await repository.check({
    review: () => ({ problems: [problem("src/lib/a.ts", moved)] }),
  });
  expect(report.open[0]?.findings[0]?.quote).toBe(moved);
  const reply = { hear: () => ({ reasons: [{ number: 1, reason: "It is shared now" }], answer: "" }) };
  const accepted = await repository.check(reply, { reply: "1 is fine, it is shared now" });
  expect(accepted.report.accepted).toHaveLength(1);
});

test("a finding whose contract is taken away closes, and the run says why", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) });
  repository.write({ ".contracts/names.md": null, ".contracts/words.md": contract("Words are whole") });
  const { report } = await repository.check({});
  expect(report.open).toEqual([]);
  expect(report.closed).toMatchObject([{ number: 1, note: "its contract was removed" }]);
});

test("a finding and an accepted reason follow their code when its file gets another name", async () => {
  using repository = new Repository(FILES);
  const code = "export const x = 1;\nexport const y = 2;\n";
  repository.write({ "src/new.ts": code });
  const both = code
    .trim()
    .split("\n")
    .map((line) => problem("src/new.ts", line));
  await repository.check({ review: () => ({ problems: both }) });
  const hear = () => ({ reasons: [{ number: 1, reason: "x is a coordinate" }], answer: "" });
  await repository.check({ hear }, { reply: "1 is fine, x is a coordinate" });

  repository.write({ "src/new.ts": null, "src/point.ts": code });
  const review = () => ({ problems: [], earlier: [{ number: 2, fixed: false, why: "It is still y." }] });
  const { report } = await repository.check({ review });
  expect(report.open.flatMap(({ findings }) => findings)).toMatchObject([
    { number: 2, path: "src/point.ts" },
  ]);
  expect(report.accepted).toMatchObject([{ number: 1, path: "src/point.ts" }]);
});

test("a reviewer that repeats an accepted finding does not make its author answer twice", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\nexport const y = x;\n" });
  const quoting = (quote: string) => () => ({
    problems: [{ ...problem("src/a.ts", quote), problem: "Nobody can tell what these are." }],
    earlier: [{ number: 1, fixed: false, why: "They still say nothing." }],
  });
  await repository.check({ review: quoting("export const x = 1;") });
  repository.write({ "src/a.ts": "export const x = 1;\nexport const y = x * 1;\n" });
  const hear = () => ({ reasons: [{ number: 1, reason: "They are coordinates." }], answer: "" });
  const review = quoting("export const y = x * 1;");
  const { report } = await repository.check({ hear, review }, { reply: "1 is fine, they are coordinates" });
  expect(report.accepted).toHaveLength(1);
  expect(report.open).toEqual([]);
});

test("findings with one cause are read as one, and a reason has to hold for each contract", async () => {
  using repository = new Repository({ ...FILES, ".contracts/words.md": contract("Words are whole") });
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const both = await repository.check({
    review: () => ({
      problems: [problem("src/a.ts", "export const x = 1;")],
    }),
    arrange: () => ({
      groups: [{ numbers: [1, 2], problem: "x says nothing.", doneWhen: "It has a name." }],
    }),
  });
  expect(both.report.open).toHaveLength(1);
  expect(both.report.open[0]?.findings.map((f) => f.issue)).toEqual([1, 1]);
  expect(both.report.open[0]?.problem).toBe("x says nothing.");

  const { report, asked } = await repository.check(
    {
      hear: () => ({ reasons: [{ number: 1, reason: "x is a coordinate" }], answer: "" }),
      check: (text) =>
        text.includes("# Names say") ? undefined : { stands: true, checked: true, why: "x is not a word." },
    },
    { reply: "1 is fine, x is a coordinate" },
  );
  expect(asked.filter((role) => role === "check")).toHaveLength(2);
  expect(report.accepted.map(({ contract: id }) => id)).toEqual(["names"]);
  expect(report.open.map(({ findings }) => findings.map(({ contract: id }) => id))).toEqual([["words"]]);
});

test("what would do the most harm is read first, because a long list is cut", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\nexport const y = 2;\nexport const z = 3;\n" });
  const lines = ["export const x = 1;", "export const y = 2;", "export const z = 3;"];
  const { report } = await repository.check({
    review: () => ({ problems: lines.map((line) => problem("src/a.ts", line)) }),
    arrange: () => ({ groups: [], worst: [3, 2] }),
  });
  expect(report.open.flatMap(({ findings }) => findings.map(({ number }) => number))).toEqual([3, 2, 1]);
  report.open[0]!.problem = "Serious problem. ".repeat(500);
  using snapshot = freeze(repository.root);
  const page = issuePage({ ...report, plan: { ...report.plan, snapshot } });
  expect(page.issues.map((issue) => issue.shown)).toEqual([true, false, false]);
  expect(page.text).toContain(page.issues[0]!.text);
  expect(page.text).not.toContain(page.issues[1]!.text);
  expect(page.text).toContain("2 more issues");
});

test("an accepted reason is told for as long as its file is in the change, whatever it quoted", async () => {
  using repository = new Repository({ ...FILES, "src/a.ts": "guard();\nexport const first = 1;\n" });
  repository.write({ "src/a.ts": "export const first = 1;\n" });
  await repository.check({
    review: () => ({ problems: [problem("src/a.ts", "modified src/a.ts (+0 -1)")] }),
  });
  const hear = () => ({ reasons: [{ number: 1, reason: "The caller guards." }], answer: "" });
  await repository.check({ hear }, { reply: "1 is fine, the caller guards" });
  repository.write({ "src/a.ts": "export const first = 1;\nexport const second = 2;\n" });
  const { report, broken } = await repository.check({});
  expect(report.accepted).toHaveLength(1);
  expect(broken).toEqual([]);
});

test("an old quote alone cannot keep a removed problem open", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) });
  repository.write({ "src/a.ts": "export const first = 2;\n" });
  const { report } = await repository.check({
    review: (_text, turn) => ({
      problems: [],
      earlier: [{ number: 1, fixed: turn > 1, why: turn === 1 ? "x remains." : "The name is now first." }],
    }),
  });
  expect(report.status).toBe(0);
  expect(report.closed).toMatchObject([{ number: 1 }]);
});

test("a rewritten problem keeps its number and gets a current quote", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) });
  repository.write({ "src/a.ts": "export const x = 3;\n" });
  const { report } = await repository.check({
    review: () => ({
      problems: [],
      earlier: [{ number: 1, fixed: false, why: "Still x.", quote: "export const x = 3;" }],
    }),
  });
  expect(report.status).toBe(1);
  expect(report.open[0]?.findings[0]).toMatchObject({ issue: 1, quote: "export const x = 3;" });
});

test("narrowing a contract cannot silently clear an open issue", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n", "src/b.ts": "export const other = 0;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) });
  repository.write({ ".contracts/names.md": FILES[".contracts/names.md"].replace("src/**", "src/b.ts") });
  const { report, memory } = await repository.check({});
  expect(report.status).toBe(1);
  expect(report.open[0]?.findings).toMatchObject([{ issue: 1, path: "src/a.ts" }]);
  expect(states({ memory })).toEqual(["open"]);
});
test("a checker corrects the repair and the explanation in the same review", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const proposed = { ...problem("src/a.ts", "export const x = 1;"), doneWhen: "Add a comment." };
  const outcome = "The name explains what the value measures.";
  const { report, memory, asked } = await repository.check({
    review: () => ({ problems: [proposed] }),
    check: () => ({ stands: true, goesWrong: "The caller cannot tell the units.", doneWhen: outcome }),
  });
  expect(asked).toEqual(["review", "check"]);
  expect(report.open[0]).toMatchObject({ problem: "The caller cannot tell the units.", doneWhen: outcome });
  expect(memory.findings[0]?.doneWhen).toBe(outcome);
});

test("unchecked advice cannot be presented as confirmed", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const review = () => ({ problems: [problem("src/a.ts", "export const x = 1;")] });
  const { report } = await repository.check({ review, check: () => ({ stands: true, doneWhen: " " }) });
  expect(report.status).toBe(2);
  expect(report.open).toHaveLength(0);
  expect(report.unfinished[0]?.why).toContain("doneWhen");
  const resumed = await repository.check({
    review,
    check: () => ({ stands: true, doneWhen: "Use the unit in the name." }),
  });
  expect(resumed.report.open[0]?.doneWhen).toBe("Use the unit in the name.");
});
