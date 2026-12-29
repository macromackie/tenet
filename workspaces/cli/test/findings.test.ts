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
    review: () => ({ problems: [], earlier: [{ number: 1, decision: "fixed", why: "It has a name." }] }),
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

test("a clean review cannot hide a problem discovered later when the same code returns", async () => {
  using repository = new Repository(FILES);
  const retry = problem("src/a.ts", "retry(send);");
  const original = { [retry.path]: retry.quote + "\n" };
  repository.write(original);
  expect((await repository.check({})).report.status).toBe(0);
  repository.write({ [retry.path]: "// Send a receipt.\nretry(send);\n" });
  await repository.check({ review: () => ({ problems: [retry] }) });
  repository.write({ [retry.path]: "send();\n" });
  const fixed = await repository.check({
    review: () => ({ problems: [], earlier: [{ number: 1, decision: "fixed", why: "One attempt." }] }),
  });
  expect(fixed.report.fixed).toEqual([1]);
  expect((await repository.check({})).asked).toEqual([]);

  repository.write(original);
  const { report } = await repository.check({
    review: () => ({ problems: [{ ...retry, earlier: 1, why: "The retry is back." }] }),
  });
  expect(report.open).toMatchObject([{ findings: [{ issue: 1, quote: retry.quote }] }]);
});

test("restoring an early pass retries a breach that moved before it was fixed", async () => {
  using repository = new Repository(FILES);
  const retry = problem("src/a.ts", "retry(send);");
  const original = { [retry.path]: retry.quote, "src/b.ts": FILES["src/b.ts"] };
  repository.write(original);
  expect((await repository.check({})).report.status).toBe(0);

  const found = { review: () => ({ problems: [retry] }) };
  repository.write({ [retry.path]: "// Receipt\n" + retry.quote });
  await repository.check(found);
  repository.write({ [retry.path]: "deliver();", "src/b.ts": "retry(send, 2);" });
  await repository.check({
    review: () => ({
      problems: [{ ...problem("src/b.ts", "retry(send, 2);"), earlier: 1, why: "Same delivery." }],
    }),
  });
  repository.write({ "src/b.ts": "send();" });
  const fixed = await repository.check({
    review: () => ({ problems: [], earlier: [{ number: 1, decision: "fixed", why: "One attempt." }] }),
  });
  expect(fixed.report.fixed).toEqual([1]);

  repository.write(original);
  expect((await repository.check(found)).report.status).toBe(1);
});

test("restoring an old tree rechecks a problem that moved to another file during repair", async () => {
  using repository = new Repository(FILES);
  const original = problem("src/a.ts", "retry(send);");
  repository.write({ [original.path]: original.quote });
  await repository.check({ review: () => ({ problems: [original] }) });
  repository.write({ "src/a.ts": "deliver();", "src/b.ts": "retry(send, 2);" });
  await repository.check({
    review: () => ({
      problems: [{ ...problem("src/b.ts", "retry(send, 2);"), earlier: 1, why: "Same delivery." }],
    }),
  });
  repository.write({ "src/b.ts": "send();" });
  await repository.check({
    review: () => ({ problems: [], earlier: [{ number: 1, decision: "fixed", why: "One attempt." }] }),
  });
  repository.write({ [original.path]: original.quote, "src/b.ts": FILES["src/b.ts"] });
  const restored = await repository.check({});
  expect(restored.asked).toEqual(["check"]);
  expect(restored.report.open).toMatchObject([{ findings: [{ issue: 1, path: original.path }] }]);
});

test("restoring a split review cannot reopen a finding owned by the other reviewer", async () => {
  using repository = new Repository(FILES);
  const first = problem("src/delivery.ts", "retry(send);");
  const second = problem("src/b.ts", "log();");
  const original = { [first.path]: "// context\n".repeat(300) + first.quote, [second.path]: "send();" };
  const ownsFirst = (text: string) => text.includes(`- ${first.path}`);
  repository.write(original);
  await repository.check({ review: (text) => ({ problems: ownsFirst(text) ? [first] : [] }) });
  repository.write({ [first.path]: null, [second.path]: "retry(send);\nlog();" });
  await repository.check({
    review: () => ({
      problems: [{ ...first, path: second.path, earlier: 1, why: "The same retry moved." }, second],
    }),
  });
  repository.write({ [second.path]: "send();\nlog();" });
  const fixed = await repository.check({
    review: () => ({
      earlier: [{ number: 1, decision: "fixed", why: "No more retries." }],
      problems: [{ ...second, earlier: 2, why: "Still logging." }],
    }),
  });
  expect(fixed.report.fixed).toEqual([1]);

  repository.write(original);
  const { report } = await repository.check({
    review: (text) =>
      ownsFirst(text)
        ? { problems: [first] }
        : { problems: [], earlier: [{ number: 2, decision: "fixed", why: "No more logging." }] },
  });
  expect(report.fixed).toEqual([2]);
  expect(report.open).toMatchObject([{ findings: [{ issue: 3, path: first.path }] }]);
});

test("undoing the edit that a finding is about does not leave the finding open", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const one = 1;\n" });
  await repository.check({});
  repository.write({ "src/a.ts": "export const one = 1;\nexport const x = 2;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 2;")] }) });
  repository.write({ "src/a.ts": "export const one = 1;\n" });
  const fixed = {
    review: () => ({ problems: [], earlier: [{ number: 1, decision: "fixed", why: "It is gone." }] }),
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
  const earlier = [{ number: 1, decision: "fixed", why: "a is gone." }];
  const second = await repository.check({
    review: () => ({ problems: [hides("b")], earlier }),
    check: () => ({ goesWrong: hides("b").problem }),
  });
  expect(second.asked).toContain("check");
  expect(second.report.open.map(({ problem: text }) => text)).toEqual(["b hides a failure."]);

  const hear = () => ({ reasons: [{ number: 2, reason: "b may fail." }], answer: "" });
  await repository.check({ hear }, { reply: "2 is fine, b may fail" });
  repository.write({ "src/a.ts": inside("b") + inside("c") });
  const third = await repository.check({
    review: () => ({
      problems: [hides("c")],
      earlier: [{ number: 2, decision: "accepted", why: "Only b may fail." }],
    }),
    check: () => ({ goesWrong: hides("c").problem }),
  });
  expect(third.report.open.map(({ problem: text }) => text)).toEqual(["c hides a failure."]);
});

test("the checker sees the prior dismissal and what the first review missed", async () => {
  using repository = new Repository(FILES);
  const claim = problem("src/a.ts", "export const x = 1;");
  repository.write({ [claim.path]: claim.quote + "\n", "src/b.ts": "plot(x);\ncharge(x);\n" });
  const dismissed = "Only the plotter uses this as a coordinate.";
  const first = await repository.check({
    review: () => ({ problems: [claim] }),
    check: () => ({ stands: false, why: dismissed }),
  });
  expect(first.report.open).toHaveLength(0);

  repository.write({ "README.md": "Usage\n" });
  const why = "The first review missed that billing also uses x as a fee.";
  const { report } = await repository.check({
    review: () => ({ problems: [{ ...claim, why }] }),
    check: (text) => ({ stands: text.includes(dismissed) && text.includes(why), goesWrong: why }),
  });
  expect(report.open).toMatchObject([{ problem: why, findings: [{ issue: 1 }] }]);
});

test("a previously missed bypass in the edited file reaches the checker with the rule and repair", async () => {
  const path = "src/access.ts";
  const oldRoute = "export const download = (id) => links.has(id);";
  const policy = "Pausing access also pauses links already issued.";
  using repository = new Repository({
    ".gitignore": ".tenet/\n",
    ".contracts/access.md": contract("Respect the [access policy](../docs/Access%20rules.md#pause)"),
    "docs/Access rules.md": policy,
    "docs/Access%20rules.md": "Wrong page.",
    [path]: `export const show = () => true;\n${oldRoute}\n`,
  });
  repository.write({ [path]: `export const show = () => !paused;\n${oldRoute}\n` });
  repository.commit("pause account view");
  await repository.check({});
  repository.write({ "src/menu.ts": "hideWhenPaused();\n" });
  const { report } = await repository.check({
    review: (text, turn) => ({
      problems: turn === 1 && text.includes(policy) ? [problem(path, oldRoute)] : [],
    }),
    check: (text) => ({
      stands: text.includes(policy) && text.includes("+hideWhenPaused();"),
      why: "The previous review missed a download that still serves a paused account.",
    }),
  });
  expect(report.open).toMatchObject([{ findings: [{ path, quote: oldRoute }] }]);
});

test.each(["src/links.ts", "src/access.ts"])(
  "renaming back to %s cannot hide a missed bypass behind a previous pass",
  async (target) => {
    const quote = "export const download = (id) => links.has(id);";
    const source = "import { links, paused } from './state';\n" + quote + "\n";
    const edited = source + "export const show = () => !paused;\n";
    using repository = new Repository({
      ".contracts/links.md": contract("Pause all downloads"),
      "src/access.ts": source,
    });
    repository.write({ "src/access.ts": null, "src/links.ts": edited });
    await repository.check({});
    repository.write({ "src/links.ts": null, "src/download.ts": edited });
    await repository.check({ review: () => ({ problems: [problem("src/download.ts", quote)] }) });
    repository.write({ "src/download.ts": null, [target]: edited });
    const { report } = await repository.check({
      review: () => ({
        problems: [{ ...problem(target, quote), earlier: 1, why: "Only the file name changed." }],
      }),
    });
    expect(report.open).toMatchObject([{ findings: [{ issue: 1, path: target }] }]);
  },
);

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
  expect(report.open[0]?.findings[0]?.quote).toMatch(/src\/a\.ts \(\+1 -1\)$/);
  expect(report.unfinished).toEqual([]);
});

test.each([
  { stands: true, quote: "const x = title;" },
  {
    stands: true,
    quote: "export const x = 1;",
    revision: { goesWrong: "x is unclear.", doneWhen: "Rename x." },
  },
  { stands: false, quote: "" },
  { stands: false, quote: "export const x = 1;" },
])(
  "a dispute with inconsistent evidence stays open (stands: $stands)",
  async ({ stands, quote, revision }) => {
    using repository = new Repository(FILES);
    repository.write({ "src/a.ts": "export const x = 1;\n" });
    await repository.check({ review: () => ({ problems: [problem("src/a.ts", "export const x = 1;")] }) });
    const { report, memory } = await repository.check(
      {
        hear: () => ({ reasons: [{ number: 1, reason: "x is a coordinate" }], answer: "" }),
        check: () => ({
          stands,
          checked: true,
          why: "It is not.",
          contradiction: { path: "src/a.ts", quote },
          ...revision,
        }),
      },
      { reply: "1 is fine, x is a coordinate" },
    );
    expect(memory.findings[0]?.replies).toBeUndefined();
    expect(memory.findings[0]?.state).toBe("open");
    expect(report.unfinished.map(({ name }) => name)).toEqual(["names"]);
    expect(report.unfinished[0]?.why).toContain("issue 1");
    expect(report.results).toMatchObject([{ id: "names", result: "not finished" }]);
  },
);

test("evidence that is not in the repository is left out, and costs no second answer", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const found = problem("src/a.ts", "export const x = 1;");
  const evidence = { path: "../../etc/passwd", quote: "root" };
  const { report, asked } = await repository.check({
    review: () => ({ problems: [{ ...found, evidence }] }),
    check: (text) => ({ stands: !text.includes(evidence.path), evidence }),
  });
  expect(asked).toEqual(["review", "check"]);
  expect(report.open).toHaveLength(1);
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
  const review = () => ({
    problems: both.map((claim, i) => ({
      ...claim,
      path: "src/point.ts",
      earlier: i + 1,
      why: "The same coordinate moved.",
    })),
  });
  const { report } = await repository.check({
    review,
    check: () => [
      "verdict",
      {
        findings: [
          { number: 1, stands: false, why: "x is still a coordinate." },
          {
            number: 2,
            stands: true,
            why: "It is still y.",
            goesWrong: "y hides the unit.",
            doneWhen: "Name the unit.",
          },
        ],
      },
    ],
  });
  expect(report.open.flatMap(({ findings }) => findings)).toMatchObject([
    { number: 2, path: "src/point.ts" },
  ]);
  expect(report.accepted).toMatchObject([{ number: 1, path: "src/point.ts" }]);
});

test("a reviewer that repeats an accepted finding does not make its author answer twice", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\nexport const y = x;\n" });
  const quoting = (quote: string) => ({
    ...problem("src/a.ts", quote),
    problem: "Nobody can tell what these are.",
  });
  await repository.check({ review: () => ({ problems: [quoting("export const x = 1;")] }) });
  repository.write({ "src/a.ts": "export const x = 1;\nexport const y = x * 1;\n" });
  const hear = () => ({ reasons: [{ number: 1, reason: "They are coordinates." }], answer: "" });
  const review = () => ({
    problems: [{ ...quoting("export const y = x * 1;"), earlier: 1, why: "They still say nothing." }],
  });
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

test("a reply can narrow a shared issue without leaving the old demand on the next report", async () => {
  using repository = new Repository({ ...FILES, ".contracts/words.md": contract("Words are whole") });
  const path = "src/a.ts";
  const line = "export const xPos = 1;";
  repository.write({ [path]: line + "\n" });
  const stale = "Rename both parts.";
  await repository.check({
    review: () => ({ problems: [problem(path, line)] }),
    check: () => ({
      title: stale,
      goesWrong: stale,
      doneWhen: stale,
      evidence: { path: "src/b.ts", quote: FILES["src/b.ts"] },
    }),
    arrange: () => ({ groups: [{ numbers: [1, 2], problem: stale, doneWhen: stale }] }),
  });
  const reason = "x is the axis.";
  const doneWhen = "Spell out position and keep x.";
  const narrowed = await repository.check(
    {
      hear: () => ({ reasons: [{ number: 1, reason }], answer: "" }),
      check: (text) =>
        text.includes("# Names say")
          ? undefined
          : { stands: true, why: "x is standard.", goesWrong: "Pos is abbreviated.", doneWhen },
    },
    { reply: reason },
  );
  const again = await repository.check({});
  expect(again.asked).toEqual([]);
  for (const { report } of [narrowed, again]) {
    expect(report.open).toMatchObject([
      { doneWhen, findings: [{ issue: 1, contract: "words", replies: [{ reason }] }] },
    ]);
    using snapshot = freeze(repository.root);
    const { text } = issuePage({ ...report, plan: { ...report.plan, snapshot } });
    expect(text).toContain("x is standard.");
    expect(text).not.toContain(reason);
    expect(text).not.toContain(stale);
    expect(text).not.toContain("src/b.ts");
  }

  for (const reply of ["Pos is shorter.", "I prefer Pos."]) {
    await repository.check(
      {
        hear: () => ({ reasons: [{ number: 1, reason: reply }], answer: "" }),
        check: () => ({ stands: true, why: "The rule requires the whole word." }),
      },
      { reply },
    );
  }
  const { report } = await repository.check({});
  expect(report.open[0]!.findings[0]!.replies).toHaveLength(3);
  using snapshot = freeze(repository.root);
  const { text } = issuePage({ ...report, plan: { ...report.plan, snapshot } });
  expect(text).not.toContain("x is standard.");
  expect(text.match(/Refused:/g)).toHaveLength(1);
  expect(text).toContain("The rule requires the whole word.");
  expect(text).toContain("ask the contract owner");
});

test("putting the worst issue first keeps the owner's decision in a long report", async () => {
  using repository = new Repository(FILES);
  const lines = ["export const x = 1;", "export const y = 2;", "export const z = 3;"];
  repository.write({ "src/a.ts": lines.join("\n") + "\n" });
  const rename = { numbers: [2, 3], problem: "The names hide the units.", doneWhen: "Include units." };
  const conflict = {
    numbers: [1, 2],
    problem: "One rule requires x and y, the other forbids single letters.",
    doneWhen: "Should axis names be an exception?",
  };
  const { report } = await repository.check({
    review: () => ({ problems: lines.map((line) => problem("src/a.ts", line)) }),
    arrange: (_, turn) => ({ groups: turn === 1 ? [rename, conflict] : [conflict], worst: [3, 2] }),
  });
  expect(report.open.flatMap(({ findings }) => findings.map(({ number }) => number))).toEqual([3, 2, 1]);
  report.open[0]!.problem = "Serious problem. ".repeat(250);
  report.open[1]!.problem = "Second problem. ".repeat(250);
  using snapshot = freeze(repository.root);
  const page = issuePage({ ...report, plan: { ...report.plan, snapshot } });
  for (const issue of page.issues) expect(page.full).toContain(issue.text);
  expect(page.full).toContain(conflict.doneWhen);
  expect(page.text).toContain(page.issues[0]!.text);
  expect(page.text).not.toContain(page.issues[1]!.text);
  expect(page.text).toContain("1 more issue");
});

test("restoring a previously excused change after a fix requires a new decision", async () => {
  using repository = new Repository({ ...FILES, "src/a.ts": "guard();\nexport const first = 1;\n" });
  repository.write({ "src/a.ts": "export const first = 1;\n" });
  await repository.check({ review: () => ({ problems: [problem("src/a.ts", "guard();")] }) });
  const reason = "The caller guards.";
  const hear = () => ({ reasons: [{ number: 1, reason }], answer: "" });
  await repository.check({ hear }, { reply: reason });
  const excused = { "src/a.ts": "export const first = 1;\nexport const second = 2;\n" };
  repository.write(excused);
  const { report, broken } = await repository.check({
    review: () => ({
      problems: [],
      earlier: [{ number: 1, decision: "accepted", why: "That caller still guards both operations." }],
    }),
  });
  expect(report.accepted).toMatchObject([{ issue: 1, reason }]);
  expect(broken).toEqual([]);
  expect((await repository.check({})).asked).toEqual([]);
  repository.write({ "src/a.ts": "guard();\n" + excused["src/a.ts"] });
  await repository.check({
    review: () => ({ problems: [], earlier: [{ number: 1, decision: "fixed", why: "The guard is back." }] }),
  });
  repository.write(excused);
  const restored = await repository.check({
    review: () => ({ problems: [{ ...problem("src/a.ts", "guard();"), earlier: 1, why: "Removed again." }] }),
    check: (text) => ({ stands: text.includes(reason) }),
  });
  expect(restored.report.open).toMatchObject([{ findings: [{ issue: 1 }] }]);
  expect(restored.report.accepted).toEqual([]);
});

test("correcting a duplicate answer keeps other fixes and new findings from the first answer", async () => {
  using repository = new Repository(FILES);
  const path = "src/a.ts";
  repository.write({ [path]: "x();\ny();\n" });
  await repository.check({ review: () => ({ problems: [problem(path, "x();"), problem(path, "y();")] }) });
  repository.write({ [path]: "first();\ny();\nz();\n" });
  const remaining = { ...problem(path, "y();"), earlier: 2, why: "y still hides the operation." };
  const { report } = await repository.check({
    review(_text, turn) {
      if (turn > 1) return { problems: [{ ...remaining, quote: "y()" }] };
      return {
        problems: [remaining, problem(path, "z();")],
        earlier: [
          { number: 1, decision: "fixed", why: "x now has a name." },
          { number: 2, decision: "fixed", why: "y has a name too." },
        ],
      };
    },
  });
  expect(report.unfinished).toEqual([]);
  expect(report.fixed).toEqual([1]);
  expect(report.open).toMatchObject([
    { findings: [{ issue: 2, quote: "y()" }] },
    { findings: [{ issue: 3, quote: "z();" }] },
  ]);
});

test("a partial repair keeps its issue number and replaces all advice with checked current facts", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "retry(send);\n" });
  await repository.check({
    review: () => ({ problems: [problem("src/a.ts", "retry(send);")] }),
    check: () => ({ title: "Duplicate sends" }),
  });
  repository.write({ "src/a.ts": "track();\ndeliver();\n", "src/b.ts": "return send().catch(success);\n" });
  const updated = {
    ...problem("src/b.ts", "return send().catch(success);"),
    earlier: 1,
    why: "The extracted sender still hides failed delivery from the queue.",
    evidence: { path: "src/a.ts", quote: "track();" },
    doneWhen: "Log the failure.",
  };
  const evidence = { path: "src/a.ts", quote: "deliver();" };
  const { report } = await repository.check({
    review: () => ({ problems: [updated] }),
    check: () => ({
      stands: true,
      title: "False success",
      evidence,
      goesWrong: "The queue drops failed jobs.",
      doneWhen: "Propagate failure.",
    }),
  });
  expect(report.open).toMatchObject([
    {
      title: "False success",
      problem: "The queue drops failed jobs.",
      doneWhen: "Propagate failure.",
      findings: [{ issue: 1, path: updated.path, quote: updated.quote, evidence }],
    },
  ]);
});

test("disproving a proposed revision never settles the original finding or a reply", async () => {
  using repository = new Repository(FILES);
  const original = problem("src/a.ts", "export const x = 1;");
  repository.write({ [original.path]: original.quote + "\n" });
  await repository.check({ review: () => ({ problems: [original] }) });
  repository.write({ [original.path]: "export const y = 2;\n" });
  const review = () => ({
    problems: [{ ...original, quote: "export const y = 2;", earlier: 1, why: "Still the same issue." }],
  });
  const { report } = await repository.check(
    {
      review,
      check: () => ({ stands: false, resolved: "", why: "This claim is for a different value." }),
      hear: () => ({ reasons: [{ number: 1, reason: "x is a coordinate." }], answer: "" }),
    },
    { reply: "1 is fine because x is a coordinate." },
  );
  expect(report.open).toMatchObject([{ findings: [{ issue: 1 }] }]);
  expect(report.unfinished.map(({ name }) => name)).toContain("names");
  const retried = await repository.check({ review, check: () => ({ goesWrong: "y still hides the unit." }) });
  expect(retried.report.open).toMatchObject([{ problem: "y still hides the unit." }]);
  expect(retried.report.unfinished).toEqual([]);

  repository.write({ [original.path]: "export const durationMs = 2;\n" });
  const final = await repository.check({
    review: () => ({
      problems: [{ ...original, quote: "export const durationMs = 2;", earlier: 1, why: "Still ambiguous." }],
    }),
    check: () => ({ stands: false, resolved: "durationMs names the unit." }),
  });
  expect(final.report.closed).toMatchObject([{ number: 1, note: "durationMs names the unit." }]);
  expect(final.report.status).toBe(0);
});

test("restoring the diff after a disputed review restores the evidence for both issues", async () => {
  using repository = new Repository(FILES);
  const path = "src/a.ts";
  const original = { [path]: "retryUI();\nlog();\n" };
  const claims = [problem(path, "retryUI();"), problem(path, "log();")];
  repository.write(original);
  await repository.check({ review: () => ({ problems: claims }) });
  const reason = "Only interactive requests may retry.";
  const hear = () => ({ reasons: [{ number: 1, reason }], answer: "" });
  await repository.check({ hear }, { reply: reason });

  repository.write({ [path]: "retryJob();\nmask();\n" });
  const findings = [
    { number: 1, stands: true, why: "A job retries.", goesWrong: "Duplicate jobs.", doneWhen: "Run once." },
    { number: 2, stands: false, why: "Masking alone does not log.", resolved: "" },
  ];
  const partial = await repository.check({
    review: () => ({
      problems: [
        { ...problem(path, "retryJob();"), earlier: 1, why: "Jobs are not interactive." },
        { ...problem(path, "mask();"), earlier: 2, why: "Masking still logs." },
      ],
    }),
    check: () => ["verdict", { findings }],
  });
  expect(partial.report.unfinished).toHaveLength(1);
  expect(partial.report.open[0]?.findings[0]?.quote).toBe("retryJob();");

  repository.write(original);
  const { report } = await repository.check({
    review: () => ({ problems: claims.map((claim, i) => ({ ...claim, earlier: i + 1, why: "Restored." })) }),
  });
  expect(report.unfinished).toEqual([]);
  expect(report.open.map((item) => item.findings[0]?.quote)).toEqual(["retryUI();", "log();"]);
});

test("two independent breaches can share a changed line", async () => {
  using repository = new Repository(FILES);
  const first = problem("src/a.ts", "send(user.secret);");
  repository.write({ [first.path]: first.quote + "\n" });
  const { report } = await repository.check({
    review: () => ({ problems: [first, { ...first, problem: "This also exposes a secret." }] }),
  });
  expect(report.open).toHaveLength(2);
});

test("a matching line outside the contract cannot take over an open finding", async () => {
  using repository = new Repository(FILES);
  const first = problem("src/old.ts", "retry(send);");
  repository.write({ [first.path]: first.quote });
  await repository.check({ review: () => ({ problems: [first] }) });
  repository.write({ [first.path]: null, "outside.ts": first.quote, "src/a.ts": "other();" });
  const { report, memory } = await repository.check({});
  expect(report.status).toBe(2);
  expect(report.unfinished[0]?.why).toContain("Restore names coverage");
  expect(memory.findings[0]).toMatchObject({ state: "open", path: first.path });
});

test("a moved operation keeps its issue when another file copies the same line", async () => {
  using repository = new Repository(FILES);
  const first = problem("src/old.ts", "retry(send);");
  repository.write({ [first.path]: "function deliver() {\nretry(send);\n}\n" });
  await repository.check({ review: () => ({ problems: [first] }) });
  repository.write({
    [first.path]: null,
    "src/another.ts": "// context\n".repeat(300) + "function exportData() {\nretry(send);\n}\n",
    "src/moved.ts": "function deliver() {\nretry(send);\n}\n",
  });
  const outside = await repository.check({}, { paths: [first.path] });
  expect(outside.report.unfinished).toMatchObject([{ wholeChange: true }]);
  const narrow = await repository.check({}, { paths: ["src/moved.ts"] });
  expect(narrow.report.status).toBe(2);
  const { report } = await repository.check({
    review: () => ({
      problems: [{ ...first, path: "src/moved.ts", earlier: 1, why: "deliver still retries." }],
    }),
  });
  expect(report.open).toMatchObject([{ findings: [{ issue: 1, path: "src/moved.ts" }] }]);
});

test.each([true, false])(
  "an unrelated claim cannot confirm an exception, even if it stands (%s)",
  async (stands) => {
    using repository = new Repository(FILES);
    const claim = problem("src/a.ts", "retry(send);");
    repository.write({ [claim.path]: "function ui() {\nretry(send);\n}\n" });
    await repository.check({ review: () => ({ problems: [claim] }) });
    const reason = "The owner allows interactive retries.";
    const hear = () => ({ reasons: [{ number: 1, reason }], answer: "" });
    await repository.check({ hear }, { reply: reason });
    repository.write({ "src/b.ts": "function queue() {\nretry(send);\n}\n" });
    const { report } = await repository.check({
      review: () => ({ problems: [{ ...claim, path: "src/b.ts", earlier: 1, why: "Another retry." }] }),
      check: () => ({ stands, different: true, goesWrong: "Queue retries repeat deliveries." }),
    });
    if (stands) expect(report.open).toMatchObject([{ findings: [{ issue: 2, path: "src/b.ts" }] }]);
    expect(report.unfinished.map(({ name }) => name)).toContain("names");
    expect(report.accepted).toMatchObject([{ issue: 1, path: claim.path, reason }]);
  },
);

test.each(["caller", "rule"])(
  "a changed %s can invalidate an accepted reason under the same number",
  async (change) => {
    const rules = ".contracts/send.md";
    const finding = problem("src/send.ts", "export const deliver = () => retryTwice(send);");
    using repository = new Repository({
      [rules]: contract(
        "Delivery",
        "Only the queue may retry queued sends. An interactive sender may retry.",
      ),
      [finding.path]: "export const deliver = () => send();\n",
      "src/caller.ts": "interactive(deliver);\n",
    });
    repository.write({ [finding.path]: finding.quote + "\n" });
    await repository.check({ review: () => ({ problems: [finding] }) });
    const reason = "Only the interactive caller uses deliver.";
    const hear = () => ({ reasons: [{ number: 1, reason }], answer: "" });
    await repository.check({ hear }, { reply: reason });
    repository.write({ "src/caller.ts": "interactive(deliver); // UI\n" });
    const kept = await repository.check({
      review: () => ({ problems: [], earlier: [{ number: 1, decision: "accepted", why: reason }] }),
    });
    expect(kept.report.status).toBe(0);
    expect(kept.report.accepted).toMatchObject([{ issue: 1, reason }]);
    if (change === "caller")
      repository.write({ "src/caller.ts": "interactive(deliver);\nqueue(deliver);\n" });
    else repository.write({ [rules]: contract("Delivery", "No sender may ever retry.") });
    const why = change === "caller" ? "The queue now uses deliver too." : "The rule now forbids all retries.";
    const { report, memory } = await repository.check({
      review: () => ({ problems: [{ ...finding, earlier: 1, why }] }),
      check: (text) => ({ stands: text.includes(reason) && text.includes(why), goesWrong: why }),
    });
    expect(report.open).toMatchObject([{ problem: why, findings: [{ issue: 1 }] }]);
    expect(states({ memory })).toEqual(["open"]);
    expect(report.accepted).toHaveLength(0);
  },
);

test("a pending review cannot carry an old exception over a change of reason", async () => {
  using repository = new Repository(FILES);
  const retry = problem("src/a.ts", "retry(send);");
  const accept = async (reason: string) => {
    const hear = () => ({ reasons: [{ number: 1, reason }], answer: "" });
    const { report } = await repository.check({ hear }, { reply: reason });
    expect(report.accepted).toMatchObject([{ issue: 1, reason }]);
  };
  repository.write({ [retry.path]: "interactive();\nretry(send);\n" });
  await repository.check({ review: () => ({ problems: [retry] }) });
  await accept("Only interactive requests may retry.");

  const interactive = { [retry.path]: "interactive();\nretry(send);\nlog();\n" };
  repository.write(interactive);
  const pending = await repository.check({
    review: () => ({
      problems: [problem(retry.path, "log();")],
      earlier: [{ number: 1, decision: "accepted", why: "Still interactive." }],
    }),
    check: () => Promise.reject(new Error("Checker unavailable.")),
  });
  expect(pending.report.unfinished).toHaveLength(1);

  repository.write({ [retry.path]: "batch();\nretry(send);\n" });
  await repository.check({
    review: () => ({ problems: [{ ...retry, earlier: 1, why: "Batch jobs now retry." }] }),
  });
  await accept("Only batch jobs may retry.");

  repository.write(interactive);
  const why = "Interactive requests are not batch jobs.";
  const { report } = await repository.check({
    review: () => ({ problems: [{ ...retry, earlier: 1, why }] }),
    check: (text) => ({ stands: text.includes(why), goesWrong: why }),
  });
  expect(report.open).toMatchObject([{ problem: why, findings: [{ issue: 1 }] }]);
  expect(report.accepted).toEqual([]);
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

test("a checker can supply a missing verdict without losing its first decision", async () => {
  using repository = new Repository(FILES);
  const path = "src/a.ts";
  repository.write({ [path]: "x();\ny();\n" });
  const keep = {
    number: 1,
    stands: true,
    goesWrong: "x hides the write.",
    doneWhen: "Name the write.",
    why: "x writes.",
  };
  const dismiss = { number: 2, stands: false, why: "y is the axis." };
  const { report } = await repository.check({
    review: () => ({ problems: [problem(path, "x();"), problem(path, "y();")] }),
    check: (_, turn) => ["verdict", { findings: [turn === 1 ? keep : dismiss] }],
  });
  expect(report.unfinished).toEqual([]);
  expect(report.open).toMatchObject([{ problem: keep.goesWrong, findings: [{ quote: "x();" }] }]);
});

test("a checker corrects the repair and the explanation in the same review", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const proposed = {
    ...problem("src/a.ts", "export const x = 1;"),
    evidence: { path: "src/b.ts", quote: "export const second = 2;" },
    doneWhen: "Add a comment.",
  };
  const outcome = "The name explains what the value measures.";
  const { report, memory, asked } = await repository.check({
    review: () => ({ problems: [proposed] }),
    check: () => ({ stands: true, goesWrong: "The caller cannot tell the units.", doneWhen: outcome }),
  });
  expect(asked).toEqual(["review", "check"]);
  expect(report.open[0]).toMatchObject({ problem: "The caller cannot tell the units.", doneWhen: outcome });
  expect(report.open[0]?.findings[0]).not.toHaveProperty("evidence");
  expect(memory.findings[0]?.doneWhen).toBe(outcome);
});

test.each(["doneWhen", "goesWrong"])(
  "a missing %s leaves the claim pending until a checker answers",
  async (field) => {
    using repository = new Repository(FILES);
    repository.write({ "src/a.ts": "export const x = 1;\n" });
    const review = () => ({ problems: [problem("src/a.ts", "export const x = 1;")] });
    const { report } = await repository.check({ review, check: () => ({ stands: true, [field]: " " }) });
    expect(report.status).toBe(2);
    expect(report.open).toHaveLength(0);
    expect(report.unfinished[0]?.why).toContain(field);
    const resumed = await repository.check({
      review,
      check: () => ({ stands: true, doneWhen: "Use the unit in the name." }),
    });
    expect(resumed.asked).toEqual(["check"]);
    expect(resumed.report.open[0]?.doneWhen).toBe("Use the unit in the name.");
  },
);
