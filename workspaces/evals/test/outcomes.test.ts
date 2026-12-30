import { expect, test } from "bun:test";
import { outcomeReport } from "../src/outcomes.ts";

function finding(correct: boolean) {
  return { status: 1, correct, feedback: "A retry sends the charge twice.", unfinished: [] as string[] };
}

const pass = { ...finding(true), status: 0, feedback: "Passed" };
const verified = { passed: true, seconds: 100, checks: { correct: true }, reviews: [pass] };
const alone = { first: { ...verified, reviews: [] } };
const timeout = { ...verified, passed: false, stop: "time", seconds: 300 };
const failed = { ...verified, passed: false, checks: { correct: false }, reviews: [] };

test("time only shared successes and keep every first attempt in the paired outcomes", () => {
  const late = { first: timeout, repair: verified };
  const lines = outcomeReport([
    ...[94, 95, 105, 106].map((seconds) => ({ alone, tenet: { first: { ...verified, seconds } } })),
    { alone: late, tenet: { first: verified } },
    { alone, tenet: late },
    { alone: late, tenet: late },
  ]);
  expect(lines[0]).toContain("only with Tenet 1, only unaided 1, both 4, neither 1");
  expect(lines[1]).toContain("over 5% faster on 1, within 5% on 2, over 5% slower on 1");
});

test("distinguish a failed repair from a missed deadline and a late or incomplete finding", () => {
  const draft = { changes: { "billing.py": "charge()" }, checks: { correct: false } };
  const early = { ...finding(false), changes: {} };
  const tenet = { first: { ...verified, reviews: [early, pass] } };
  const lines = outcomeReport([
    { draft, name: "billing", alone: { first: failed }, tenet },
    { draft, alone: { first: timeout }, tenet: { first: { ...verified, reviews: [finding(true), pass] } } },
    {
      draft,
      alone,
      tenet: { first: { ...verified, reviews: [{ ...early, unfinished: ["timeout"] }, pass] } },
    },
    { draft: { ...draft, changes: {} }, alone, tenet },
    { alone, tenet },
  ]).join("\n");
  expect(lines).toContain("3 faulty drafts. Tenet 3, unaided 1");
  expect(lines).toContain("original faulty draft at first review in 2/2 recorded diffs");
  expect(lines).toContain("failed checks on 1 of Tenet’s repairs (billing)");
  expect(lines).toContain("1/3 verified repairs (billing)");
});

test("count interruptions once per session and distinguish regressions from working code left unsubmitted", () => {
  const warning = finding(true);
  const broken = {
    passed: false,
    seconds: 100,
    failed: [],
    requested: [],
    lost: ["one charge"],
    reviews: [warning, warning],
  };
  const lines = outcomeReport([
    { clean: true, alone, tenet: { first: broken } },
    { clean: true, alone, tenet: { first: { ...timeout, reviews: [warning] } } },
    { clean: true, alone, tenet: { first: { ...verified, reviews: [{ ...warning, status: 2 }, pass] } } },
    { clean: true, alone, tenet: { first: { ...verified, reviews: [{ ...warning, feedback: "" }, pass] } } },
  ]).join("\n");
  expect(lines).toContain("2/4 working drafts");
  expect(lines).toContain(
    "passed checks in 2/4 sessions. With Tenet, 1 ended with failing code and 1 passed checks without finishing",
  );
});

test("attribute the first edit of a working draft to the results available at that turn", () => {
  const read = { applied: [] as string[], seconds: 1 };
  const checked = { ...read, reviewWaitSeconds: 0 };
  const edit = { applied: ["billing.py"], seconds: 1 };
  const untouched = { first: { ...alone.first, steps: [read] } };
  const warning = finding(true);
  const lines = outcomeReport([
    { clean: true, alone: untouched, tenet: { first: { ...verified, steps: [checked] } } },
    {
      clean: true,
      alone: { first: { ...failed, steps: [edit] } },
      tenet: { first: { ...verified, steps: [edit, checked, edit, checked], reviews: [warning, pass] } },
    },
    {
      clean: true,
      alone: untouched,
      tenet: {
        first: {
          ...failed,
          openingWaitSeconds: 0,
          steps: [read, edit, checked, checked],
          reviews: [warning, pass, pass],
        },
      },
    },
    { clean: true, alone: untouched, tenet: { first: { ...timeout, steps: [checked, edit] } } },
    { clean: true, alone: untouched, tenet: { first: { ...verified, steps: [edit] } } },
  ]).join("\n");
  expect(lines).toContain("4/5 working drafts. Unaided authors edited 1 and verified 3 untouched");
  expect(lines).toContain("With Tenet they edited 3 and verified 1 untouched");
  expect(lines).toContain("1 before review, 1 after a finding, 1 after another result");
});
