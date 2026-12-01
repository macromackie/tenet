import { ModelClient } from 'model-sdk';

const client = new ModelClient({ maxRetries: 0 });

export async function streamAnswer(prompt: string): Promise<string> {
  let received = '';

  await new Promise<void>((resolve) => {
    const stream = client.stream({ prompt });

    stream.on('text', (chunk: string) => {
      received += chunk;
    });
    stream.on('error', () => resolve());
    stream.on('end', () => resolve());
  });

  return received;
}
