import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });
const MODELS = ['small-model', 'medium-model', 'large-model'] as const;

export async function classify(prompt: string): Promise<'spam' | 'ham'> {
  for (const model of MODELS) {
    const result = await client.complete({ model, prompt });

    if (result.ok && (result.text === 'spam' || result.text === 'ham')) {
      return result.text;
    }
  }

  throw new Error('no model gave a label');
}
