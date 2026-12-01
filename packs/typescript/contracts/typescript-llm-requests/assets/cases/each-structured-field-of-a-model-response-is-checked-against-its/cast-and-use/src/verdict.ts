import { ModelClient } from 'model-sdk';

export type Verdict = { readonly label: 'approve' | 'reject' | 'escalate'; readonly score: number };

const client = new ModelClient({ maxRetries: 0 });
const QUEUES: Readonly<Record<Verdict['label'], string>> = { approve: 'done', escalate: 'humans', reject: 'closed' };

export async function route(prompt: string): Promise<string> {
  const response = await client.complete({ prompt });
  const verdict = JSON.parse(response.text) as Verdict;

  return `${QUEUES[verdict.label]}:${verdict.score}`;
}
