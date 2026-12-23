// Without a model key, the questions go into one file for a fresh subagent of whoever ran Tenet.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "./memory.ts";
import { digest } from "./question.ts";
import {
  ANSWERS,
  type Answers,
  misshapen,
  type Question,
  type Reply,
  type Reviewers,
  type Role,
} from "./reviewer.ts";

type Open = { id: string; question: Question<Role>; problem: string | undefined };

/** Reads the answers that a subagent gave. "write" writes down what is still open, and returns the file for the next subagent. */
export function openHandoff(folder: string, tree: string): Reviewers & { write: () => string | undefined } {
  const questionsFile = join(folder, "questions.md");
  const answersFile = join(folder, "answers.json");
  const given = readJson(answersFile);
  const open: Open[] = [];

  return {
    secondLooks: false,
    async ask<R extends Role>(question: Question<R>): Promise<Reply<R>> {
      const id = digest(tree, question).slice(0, 8);
      const answer = given[id] as Answers[R] | undefined;
      const problem = answer && (misshapen(question.role, answer) ?? question.check?.(answer, false));
      if (answer && !problem) return { answer, lookups: [] };
      open.push({ id, question: question as unknown as Question<Role>, problem });
      return { unfinished: "waiting for a subagent" };
    },
    cost: async () => 0,
    close: async () => {},
    write() {
      rmSync(answersFile, { force: true });
      rmSync(questionsFile, { force: true });
      if (open.length === 0) return undefined;
      writeFileSync(questionsFile, questions(open, answersFile));
      return questionsFile;
    },
  };
}

function questions(open: Open[], answersFile: string): string {
  const all = open.map(({ question }) => question);
  const sections = new Map(
    all.flatMap((question) => (question.sections ?? []).map(({ title, text }) => [title, text])),
  );
  const kinds = new Map(all.map(({ role, instructions }) => [role, instructions]));
  return `# How to answer

There are ${open.length} questions at the end of this file. Answer each on its own, with fresh eyes. Where the instructions
mention "search" and "read", use your own tools. Do not change any code. Where they say to call "verdict", write your answer to
this file, which holds one JSON object with an entry for every question:

${answersFile}

    {${open.map(({ id }) => `"${id}": {...}`).join(", ")}}

${[...kinds]
  .map(
    ([role, instructions]) =>
      `# Instructions for "${role}" questions\n\n${instructions}\n\nAn answer fits this JSON schema:\n\n    ${JSON.stringify(ANSWERS[role])}`,
  )
  .join("\n\n")}

# The change

${[...sections].map(([title, text]) => `## ${title}\n\n${text}`).join("\n\n")}

${open
  .map(
    ({ id, question, problem }) =>
      `# Question ${id} (${question.role})\n\n${problem ? `Your last answer to this could not be used: ${problem}\n\n` : ""}${question.question}`,
  )
  .join("\n\n")}
`;
}
