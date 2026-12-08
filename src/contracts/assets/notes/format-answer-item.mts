/** Formatting one single-line `## Answers` bullet item for `assets/notes.md`. */

/** Input of `formatAnswerItem`. */
type FormatAnswerItemInput = Readonly<{
  answer: string;
  date: string;
  question: string;
  who: string;
}>;

type FlattenTextInput = Readonly<{ text: string }>;

const WHITESPACE_RUN = /\s+/gv;

function normalizeText({ text }: FlattenTextInput): string {
  return text.trim().replaceAll(WHITESPACE_RUN, ' ');
}

/** Formats one `## Answers` line: `- <date>, <who>: <question> Answer: <answer>`. */
export function formatAnswerItem({ answer, date, question, who }: FormatAnswerItemInput): string {
  const flatWho = normalizeText({ text: who });
  const flatQuestion = normalizeText({ text: question });
  const flatAnswer = normalizeText({ text: answer });

  return `- ${date}, ${flatWho}: ${flatQuestion} Answer: ${flatAnswer}`;
}
