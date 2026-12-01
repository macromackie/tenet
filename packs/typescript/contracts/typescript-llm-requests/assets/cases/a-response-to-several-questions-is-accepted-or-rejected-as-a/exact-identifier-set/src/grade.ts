import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function gradeAll(questionIds: readonly string[], prompt: string): Promise<ReadonlyMap<string, string>> {
  const response = await client.complete({ prompt });
  const parsed = JSON.parse(response.text) as Record<string, string>;
  const answered = Object.keys(parsed);
  const requested = new Set(questionIds);

  if (answered.length !== requested.size || answered.some((id) => !requested.has(id))) {
    throw new Error('answer does not match the requested question ids');
  }

  return new Map(Object.entries(parsed));
}
