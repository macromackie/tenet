import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export async function classify(prompt: string): Promise<'spam' | 'ham'> {
  let tries = 0;

  while (true) {
    tries += 1;

    const result = await client.complete({ prompt });

    if (!result.ok) {
      if (RETRYABLE_STATUS.has(result.error.status) && tries < 3) {
        continue;
      }

      throw result.error;
    }

    if (result.text !== 'spam' && result.text !== 'ham') {
      throw new Error(`unexpected label ${result.text}`);
    }

    return result.text;
  }
}
