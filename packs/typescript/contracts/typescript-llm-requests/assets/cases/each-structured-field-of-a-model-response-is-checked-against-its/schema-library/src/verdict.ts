import { ModelClient } from 'model-sdk';
import { z } from 'zod';

const VerdictSchema = z.object({
  label: z.enum(['approve', 'reject', 'escalate']),
  score: z.number().int().min(0).max(10),
});

export type Verdict = z.infer<typeof VerdictSchema>;

const client = new ModelClient({ maxRetries: 0 });

export async function review(prompt: string): Promise<Verdict> {
  const response = await client.complete({ prompt });
  const raw: unknown = JSON.parse(response.text);

  return VerdictSchema.parse(raw);
}
