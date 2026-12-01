import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function gradeAll(questionIds: readonly string[], prompt: string): Promise<ReadonlyMap<string, string>> {
  const response = await client.complete({ prompt });
  const parsed = JSON.parse(response.text) as Record<string, string>;

  return new Map(questionIds.map((id) => [id, parsed[id] ?? 'unknown']));
}
