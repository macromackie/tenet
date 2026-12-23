// What Tenet has to beat: one agent that gets every contract, the same change and the same tools, and no second look.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Contract } from "../src/contracts.ts";
import type { Snapshot } from "../src/git.ts";
import { parts, REVIEW } from "../src/question.ts";
import { MODELS, openReviewers } from "../src/reviewer.ts";
import type { Claim } from "./run.ts";

export async function plainAgent(snapshot: Snapshot, contracts: Contract[], model: string) {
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
  if ("unfinished" in reply) return { cost, claims: [] as Claim[], unfinished: [reply.unfinished] };
  const claims: Claim[] = reply.answer.problems.map(({ path, quote, problem }) => ({
    contract: /\[(.+?)\]/.exec(problem)?.[1] ?? "?",
    path,
    quote,
    problem,
    state: "open",
  }));
  return { cost, claims, unfinished: [] as string[] };
}
