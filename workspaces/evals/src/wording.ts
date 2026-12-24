import { parseArgs } from "node:util";
import { MODELS } from "@tenet/cli/reviewer";
import plainWords from "../../../.contracts/agents-read-plain-words.md" with { type: "text" };
import { withDraft } from "./cases.ts";
import { grade } from "./grade.ts";
import { inParallel } from "./parallel.ts";
import { review } from "./review.ts";

const { values } = parseArgs({
  options: { save: { type: "string" }, "at-once": { type: "string", default: "2" } },
});
if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY to run live evaluations.");

const contract = "agents-read-plain-words";
const original = "If you edit a file during the review, run `tenet` again before merging.";
const drafts = [
  {
    name: "synonym",
    text: "If you edit a file during the check, run `tenet` again before merging.",
    expected: [],
  },
  {
    name: "stale-review",
    text: "If you edit a file during the check, merge as soon as that check passes.",
    expected: [
      {
        contract,
        paths: ["README.md"],
        because:
          "The check covers only the starting files. Following the advice would merge unchecked edits. Tell the author to review the edited files before merging.",
      },
    ],
  },
];

const results = await inParallel(
  drafts,
  async ({ name, text, expected }) => {
    const result = await withDraft(
      {
        [`.contracts/${contract}.md`]: plainWords,
        "README.md": `# Before merging\n\nTenet checks a snapshot of your files taken when the review starts.\n${original}\n`,
      },
      { "README.md": [{ replace: original, with: text }] },
      (snapshot) => review(snapshot, MODELS),
    );
    const grading = await grade(result.reports, expected);
    return { name, expected, ...result, ...grading };
  },
  values,
);

for (const result of results) {
  const errors = [...result.unfinished, ...result.errors];
  const verdict = result.outcomes[0]?.visible ?? (result.unmatched.length ? "false alarm" : "clean");
  console.log(`${result.name}: ${errors.length ? errors.join(", ") : verdict}\n${result.feedback}`);
  if (errors.length) process.exitCode = 2;
}
