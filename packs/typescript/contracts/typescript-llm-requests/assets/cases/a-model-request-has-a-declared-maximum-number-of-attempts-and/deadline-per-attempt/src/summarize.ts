import { ModelClient } from 'model-sdk';

const MAX_ATTEMPTS = 3;
const ATTEMPT_TIMEOUT_MS = 60_000;

const client = new ModelClient({ maxRetries: 0 });

export async function summarize(text: string): Promise<string> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const response = await client.complete({ prompt: `Summarize: ${text}`, signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) });

    if (response.ok) {
      return response.text;
    }
  }

  throw new Error('summary failed');
}
