import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function askForYesNo(prompt: string): Promise<'yes' | 'no'> {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const result = await client.complete({ prompt, temperature: 1 });

    if (result.ok && (result.text === 'yes' || result.text === 'no')) {
      return result.text;
    }
  }

  throw new Error('no usable answer');
}
