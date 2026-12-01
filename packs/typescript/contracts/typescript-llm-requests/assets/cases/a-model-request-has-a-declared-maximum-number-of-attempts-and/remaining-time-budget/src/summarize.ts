import { ModelClient } from 'model-sdk';

const ATTEMPT_LIMIT = 3;
const BUDGET_MS = 60_000;

const client = new ModelClient({ retries: 0 });

export async function summarize(text: string): Promise<string> {
  const endsAt = Date.now() + BUDGET_MS;

  for (let tries = 0; tries < ATTEMPT_LIMIT; tries += 1) {
    const left = endsAt - Date.now();

    if (left <= 0) {
      break;
    }

    const response = await client.complete({ prompt: `Summarize: ${text}`, signal: AbortSignal.timeout(left) });

    if (response.ok) {
      return response.text;
    }
  }

  throw new Error('summary failed');
}
