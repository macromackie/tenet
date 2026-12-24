import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { contract, problem, Repository } from "./fixture.ts";

test("without a key the questions go into a file, and the answers beside them count", async () => {
  using repository = new Repository({
    "src/a.ts": "export const first = 1;\n",
    ".contracts/names.md": contract("Names"),
  });
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  const first = await repository.check(undefined);
  expect(first.report.unfinished).not.toEqual([]);
  const questions = readFileSync(first.report.questions!, "utf8");
  expect(questions).toContain("export const x = 1;");

  const ids = [...questions.matchAll(/^# Question (\w+) \((\w+)\)/gm)];
  const answers = Object.fromEntries(
    ids.map(([, id = "", role]) => {
      const problems = [problem("src/a.ts", "export const x = 1;")];
      return [id, role === "review" ? { problems } : { clashes: [] }] as const;
    }),
  );
  writeFileSync(join(repository.root, ".tenet/answers.json"), JSON.stringify(answers));
  const { report } = await repository.check(undefined);
  expect(report.questions).toBeUndefined();
  expect(report.unfinished).toEqual([]);
  expect(report.open[0]?.findings[0]).toMatchObject({ number: 1, confirmed: false });

  const typo = await repository.check(undefined, { reply: "7 is fine: x is a coordinate" });
  expect(typo.report.heard?.answer).toContain("the number of one open issue");

  // A reason is judged by the subagent too, and never waved through.
  const reply = "1 is fine: x is a coordinate";
  const asked = await repository.check(undefined, { reply });
  const judging = readFileSync(asked.report.questions!, "utf8");
  expect(judging).toContain("x is a coordinate");
  const [, id = ""] = /^# Question (\w+) \(check\)/m.exec(judging) ?? [];
  const verdict = {
    findings: [{ number: 1, stands: false, checked: false, why: "Nothing here says otherwise." }],
  };
  writeFileSync(join(repository.root, ".tenet/answers.json"), JSON.stringify({ [id]: verdict }));
  const settled = await repository.check(undefined, { reply });
  expect(settled.report.open).toEqual([]);
  expect(settled.report.accepted[0]?.reason).toBe("x is a coordinate");
  const after = await repository.check(undefined, { reply: "What else?" });
  expect(after.report.heard?.answer).toContain("no open issues");
  const independent = await repository.check({});
  expect(independent.asked).toContain("review");
}, 20_000);
