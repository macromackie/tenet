import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function gradeAll(questionIds: readonly string[], prompt: string): Promise<ReadonlyMap<string, string>> {
  const response = await client.complete({ prompt });
  const parsed = JSON.parse(response.text) as Record<string, string>;
  const grades = new Map<string, string>();

  for (const [id, grade] of Object.entries(parsed)) {
    grades.set(id, grade);
  }

  if (!questionIds.every((id) => grades.has(id))) {
    throw new Error('some questions are unanswered');
  }

  return grades;
}
