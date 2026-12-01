import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function extractTitle(document: string): Promise<string> {
  const response = await client.complete({ prompt: `Title of: ${document}`, maxTokens: 64 });

  if (response.stopReason !== 'end_turn') {
    throw new Error(`response stopped early: ${response.stopReason}`);
  }

  const parsed: unknown = JSON.parse(response.text);

  if (typeof parsed !== 'object' || parsed === null || typeof (parsed as { title?: unknown }).title !== 'string') {
    throw new Error('response does not match the schema');
  }

  return (parsed as { title: string }).title;
}
