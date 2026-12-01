import { ModelClient } from 'model-sdk';

type Graded = { readonly id: string; readonly grade: string };

const client = new ModelClient({ maxRetries: 0 });

export async function gradeAll(questionIds: readonly string[], prompt: string): Promise<readonly Graded[]> {
  const response = await client.complete({ prompt });
  const answers = JSON.parse(response.text) as readonly Graded[];
  const ids = answers.map((answer) => answer.id).toSorted();
  const wanted = questionIds.toSorted();

  if (ids.length !== wanted.length || ids.some((id, index) => id !== wanted[index])) {
    throw new Error('answers are not exactly the requested questions');
  }

  return answers;
}
