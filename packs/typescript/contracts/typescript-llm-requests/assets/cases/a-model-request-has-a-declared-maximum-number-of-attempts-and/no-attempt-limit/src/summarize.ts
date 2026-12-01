import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });
const deadline = AbortSignal.timeout(60_000);

export async function summarize(text: string): Promise<string> {
  for (;;) {
    const response = await client.complete({ prompt: `Summarize: ${text}`, signal: deadline });

    if (response.ok) {
      return response.text;
    }
  }
}
