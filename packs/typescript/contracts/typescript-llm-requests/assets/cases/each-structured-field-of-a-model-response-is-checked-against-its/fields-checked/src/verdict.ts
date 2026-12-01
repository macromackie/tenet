import { ModelClient } from 'model-sdk';

const LABELS = ['approve', 'reject', 'escalate'] as const;

export type Verdict = { readonly label: (typeof LABELS)[number]; readonly score: number };

const client = new ModelClient({ maxRetries: 0 });

function readVerdict(raw: unknown): Verdict {
  const { label, score } = raw as { label?: unknown; score?: unknown };

  if (typeof label !== 'string' || !LABELS.some((allowed) => allowed === label)) {
    throw new Error('label is not an allowed value');
  }

  if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 10) {
    throw new Error('score is not an integer from 0 to 10');
  }

  return { label: label as Verdict['label'], score };
}

export async function review(prompt: string): Promise<Verdict> {
  const response = await client.complete({ prompt });

  return readVerdict(JSON.parse(response.text));
}
