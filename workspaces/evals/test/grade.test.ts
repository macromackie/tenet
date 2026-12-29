import { expect, test } from "bun:test";
import { grade, type Stages } from "../src/grade.ts";

const expected = {
  contract: "passes",
  paths: ["cancel.ts"],
  because: "A cancelled loan still opens a locker.",
};
const locations = [{ contract: "passes", path: "cancel.ts" }];
const good = { locations, text: "End passes before deleting the loan." };
const bad = { locations, text: "Find passes by loan ID after deleting the loan." };
const judge = async (_expected: string, text: string) => ({
  cost: 1,
  answer: { cause: true, consequence: true, fix: text === good.text, why: "The order matters." },
});
const all: Stages = { reviewer: [good], checker: [good], coordinator: [good], visible: [good] };

test("a dropped report earns credit only for the reviewer", async () => {
  const dropped = { reviewer: [good], checker: [], coordinator: [], visible: [] };
  const { outcomes, unmatched } = await grade(dropped, [expected], [], judge);
  expect(outcomes[0]).toMatchObject({ reviewer: "caught", checker: "absent", visible: "absent" });
  expect(unmatched).toEqual([]);
  const wrong = await grade({ ...dropped, reviewer: [bad] }, [expected], [], judge);
  expect(wrong.outcomes[0]?.reviewer).toBe("bad fix");
});

test("the final answer loses credit when grouping weakens a checked repair", async () => {
  const { outcomes, unmatched, gradingCost } = await grade(
    { ...all, coordinator: [bad], visible: [bad] },
    [expected],
    [],
    judge,
  );
  expect(outcomes[0]).toMatchObject({ checker: "caught", coordinator: "bad fix", visible: "bad fix" });
  expect(unmatched).toEqual([bad]);
  expect(gradingCost).toBe(2);
});

test("a deferred issue earns no visible credit", async () => {
  const { outcomes } = await grade({ ...all, visible: [] }, [expected], [], judge);
  expect(outcomes[0]).toMatchObject({ coordinator: "caught", visible: "absent" });
});

test("another contract can deliver a fix without earning credit for the expected rule", async () => {
  const other = { contract: "another", path: "cancel.ts" };
  const visible = [
    { ...good, locations: [other] },
    { ...bad, locations: [other] },
    { ...good, locations: [{ ...other, path: "unrelated.ts" }] },
  ];
  const result = await grade({ ...all, visible }, [expected], [], judge);
  expect(result.outcomes[0]).toMatchObject({ visible: "absent", delivered: true });
  expect(result.unmatched).toEqual(visible.slice(1));
});

test("one combined issue can resolve two distinct problems without duplicating its grade", async () => {
  const other = { contract: "other", paths: ["write.ts"], because: "Deletion loses the pass IDs." };
  const combined = { ...good, locations: [...locations, { contract: "other", path: "write.ts" }] };
  const { outcomes, gradingCost } = await grade(
    { ...all, coordinator: [combined], visible: [combined] },
    [expected, other],
    [],
    judge,
  );
  expect(outcomes.map((o) => o.visible)).toEqual(["caught", "caught"]);
  expect(gradingCost).toBe(2);
});

test("a grading failure is distinct from a miss, a clean change or an unmatched finding", async () => {
  const result = await grade(all, [expected, { ...expected, contract: "other" }], [], async () => ({
    cost: 0,
    error: "timed out",
  }));
  expect(result.outcomes.map((o) => o.visible)).toEqual(["ungraded", "absent"]);
  expect(result.unmatched).toHaveLength(0);
  expect(result.errors).toEqual(["timed out"]);
  const clean = await grade(all, [], [], judge);
  expect(clean.unmatched).toEqual([good]);
});
