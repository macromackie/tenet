import { hasSeen, save } from './ledger.ts';

export async function receive(request: Request): Promise<Response> {
  const id = request.headers.get('webhook-id') ?? '';

  if (await hasSeen(id)) {
    return new Response(null, { status: 200 });
  }

  await save(id, await request.text());

  return new Response(null, { status: 200 });
}
