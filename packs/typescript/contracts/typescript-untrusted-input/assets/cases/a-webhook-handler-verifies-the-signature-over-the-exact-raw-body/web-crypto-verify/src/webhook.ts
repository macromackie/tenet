const KEY_BYTES = new TextEncoder().encode('placeholder-secret');

export async function receive(request: Request): Promise<Response> {
  const key = await crypto.subtle.importKey('raw', KEY_BYTES, { hash: 'SHA-256', name: 'HMAC' }, false, ['verify']);
  const body = await request.arrayBuffer();
  const signature = Uint8Array.from(Buffer.from(request.headers.get('x-signature') ?? '', 'hex'));

  if (!(await crypto.subtle.verify('HMAC', key, signature, body))) {
    return new Response(null, { status: 401 });
  }

  const event = JSON.parse(new TextDecoder().decode(body)) as { type: string };

  return Response.json({ received: event.type });
}
