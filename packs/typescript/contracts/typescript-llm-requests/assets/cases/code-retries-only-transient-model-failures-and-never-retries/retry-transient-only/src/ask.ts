import { ModelClient, ModelError } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

function isTransient(error: ModelError): boolean {
  return error.status === 429 || error.status >= 500 || error.code === 'timeout';
}

export async function ask(prompt: string): Promise<string> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const result = await client.complete({ prompt });

    if (result.ok) {
      return result.text;
    }

    if (!isTransient(result.error) || attempt === 3) {
      throw result.error;
    }
  }

  throw new Error('unreachable');
}
