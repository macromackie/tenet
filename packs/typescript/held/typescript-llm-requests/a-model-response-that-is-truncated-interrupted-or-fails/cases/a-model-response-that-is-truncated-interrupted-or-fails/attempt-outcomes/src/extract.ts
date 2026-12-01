import { ModelClient } from 'model-sdk';

export type Attempt = { readonly kind: 'answer'; readonly title: string } | { readonly kind: 'failed'; readonly reason: string };

const client = new ModelClient({ maxRetries: 0 });

function readTitle(value: unknown): string | undefined {
  const title = typeof value === 'object' && value !== null ? (value as { title?: unknown }).title : undefined;

  return typeof title === 'string' ? title : undefined;
}

export async function attemptTitle(document: string): Promise<Attempt> {
  const response = await client.complete({ prompt: `Title of: ${document}` });

  if (response.finishReason !== 'stop') {
    return { kind: 'failed', reason: `finish reason ${response.finishReason}` };
  }

  const title = readTitle(JSON.parse(response.text));

  return title === undefined ? { kind: 'failed', reason: 'schema mismatch' } : { kind: 'answer', title };
}
