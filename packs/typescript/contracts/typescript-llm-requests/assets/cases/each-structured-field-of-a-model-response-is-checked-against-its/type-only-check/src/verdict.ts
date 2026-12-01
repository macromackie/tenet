import { ModelClient } from 'model-sdk';

const QUEUES: Readonly<Record<string, string>> = { approve: 'done', escalate: 'humans', reject: 'closed' };

const client = new ModelClient({ maxRetries: 0 });

export async function route(prompt: string): Promise<{ readonly queue: string; readonly percent: number }> {
  const response = await client.complete({ prompt });
  const raw = JSON.parse(response.text) as { label?: unknown; score?: unknown };

  if (typeof raw.label !== 'string' || typeof raw.score !== 'number') {
    throw new Error('reply has the wrong field types');
  }

  return { percent: raw.score * 10, queue: QUEUES[raw.label] ?? 'humans' };
}
