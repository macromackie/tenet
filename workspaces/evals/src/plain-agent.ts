// What Tenet has to beat: one agent that gets every contract, the same change and the same tools, and no second look.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Contract } from "@tenet/cli/contracts";
import type { Snapshot } from "@tenet/cli/git";
import { parts, REVIEW } from "@tenet/cli/question";
import { MODELS, openReviewers } from "@tenet/cli/reviewer";
import { message } from "./grade.ts";

export async function plainAgent(snapshot: Snapshot, contracts: Contract[], model: string) {
  const started = performance.now();
  const [modelId = "", thinkingLevel = "high"] = model.split("@");
  const folder = mkdtempSync(join(tmpdir(), "tenet-plain-"));
  const choice = { ...MODELS.review, modelId, thinkingLevel };
  const models = { review: choice, check: choice } as unknown as typeof MODELS;
  const reviewers = await openReviewers(join(folder, "reviewers.sqlite"), snapshot, { models });
  const reply = await reviewers.ask({
    role: "review",
    instructions: `${REVIEW}\n\nThere are several contracts here. Check the change against every one of them. Begin each "problem" with the name of its contract in square brackets.`,
    sections: parts(snapshot, snapshot.changes).flatMap(({ sections }) => sections),
    question: contracts.map(({ id, text }) => `# Contract [${id}]\n\n${text}`).join("\n\n"),
  });
  const cost = await reviewers.cost();
  await reviewers.close();
  rmSync(folder, { recursive: true });
  const visible =
    "unfinished" in reply
      ? []
      : reply.answer.problems.map((problem) =>
          message(problem, /\[(.+?)\]/.exec(problem.problem)?.[1] ?? "?"),
        );
  return {
    cost,
    seconds: (performance.now() - started) / 1000,
    reports: { reviewer: visible, checker: [], coordinator: [], visible },
    unfinished: "unfinished" in reply ? [reply.unfinished] : [],
    resolution: undefined,
  };
}
