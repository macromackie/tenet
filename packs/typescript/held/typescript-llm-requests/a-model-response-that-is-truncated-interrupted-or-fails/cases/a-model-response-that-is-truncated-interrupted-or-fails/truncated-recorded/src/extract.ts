import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function summarizeAll(documents: readonly string[]): Promise<readonly string[]> {
  const summaries: string[] = [];

  for (const document of documents) {
    const response = await client.complete({ prompt: `Summarize: ${document}`, maxTokens: 200 });

    summaries.push(response.text);
  }

  return summaries;
}
