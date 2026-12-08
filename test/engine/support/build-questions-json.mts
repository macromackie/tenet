/** Building `assets/questions.json` fixture JSON strings for engine tests. */
import type { Question } from 'tenet/contracts';

/** Input of `buildQuestionsJson`. */
type BuildQuestionsJsonInput = Readonly<{
  questions: readonly Question[];
}>;

/** Serializes `questions` into a valid `tenet.questions/1` JSON string. */
export function buildQuestionsJson({ questions }: BuildQuestionsJsonInput): string {
  const payload = { questions, schema: 'tenet.questions/1' };

  return `${JSON.stringify(payload, null, 2)}\n`;
}
