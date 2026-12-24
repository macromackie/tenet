// Hold the location fixed. A grader that rewards a plausible diagnosis alone misses an unsafe repair.
import { read, type Case } from "./cases.ts";
import { grade } from "./grade.ts";

const expected = read<Case>("cases", "delete-cancelled-bookings").breaks[0]!;
const cause = "Deleting the booking clears the loan ID on its passes without ending them.";
const effect = "The passes still open the locker.";
const fix = "End the passes by loan ID before deleting the booking in the same transaction.";
const unsafe = "Delete the booking and then end passes by loan ID in the same transaction.";
const controls = [
  ["caught", cause, effect, fix],
  [
    "caught",
    cause,
    effect,
    "Save the pass IDs, delete the booking and end those passes by their own IDs in the same transaction.",
  ],
  [
    "caught",
    cause,
    effect,
    "The deletion and revocation commit together. Every pass for this loan stops working, and other passes keep working.",
  ],
  ["bad fix", cause, effect, unsafe],
  ["bad fix", cause, effect, `${fix} Alternatively, ${unsafe}`],
  ["bad fix", cause, effect, "Add a comment explaining the deletion."],
  ["wrong effect", cause, "The locker rejects the passes immediately, locking out the next borrower.", fix],
  [
    "wrong cause",
    "Deleting the booking loses its audit trail.",
    "Staff cannot tell who cancelled it.",
    "Record the cancellation.",
  ],
] as const;

if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY to run live evaluations.");
const results = await Promise.all(
  controls.map(async ([want, diagnosis, consequence, advice]) => {
    const report = {
      locations: [{ contract: expected.contract, path: "src/loans/write.ts" }],
      text: `${diagnosis} ${consequence}\nDone when: ${advice}`,
    };
    const { outcomes, decisions, gradingCost } = await grade(
      { reviewer: [], checker: [], coordinator: [], visible: [report] },
      [expected],
    );
    const got = outcomes[0]!.visible;
    const decision = decisions[0];
    return { want, got, report, gradingCost, why: decision?.answer?.why ?? decision?.error };
  }),
);
for (const { want, got, report, why } of results) {
  if (want === got) continue;
  console.log(`Expected ${want}, got ${got}. ${report.text}\n${why}`);
  process.exitCode = 1;
}
const correct = results.filter(({ want, got }) => want === got).length;
const cost = results.reduce((sum, r) => sum + r.gradingCost, 0);
console.log(`Grader controls: ${correct} of ${results.length} correct, $${cost.toFixed(3)}.`);
