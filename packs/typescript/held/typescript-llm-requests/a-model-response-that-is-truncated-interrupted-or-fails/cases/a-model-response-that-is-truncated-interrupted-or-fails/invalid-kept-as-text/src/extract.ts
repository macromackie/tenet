import { ModelClient } from 'model-sdk';

export type Rating = { readonly stars: number };

const client = new ModelClient({ maxRetries: 0 });

function isRating(value: unknown): value is Rating {
  return typeof value === 'object' && value !== null && typeof (value as { stars?: unknown }).stars === 'number';
}

export async function rate(review: string): Promise<Rating | string> {
  const response = await client.complete({ prompt: `Rate: ${review}` });
  const parsed: unknown = JSON.parse(response.text);

  return isRating(parsed) ? parsed : response.text;
}
