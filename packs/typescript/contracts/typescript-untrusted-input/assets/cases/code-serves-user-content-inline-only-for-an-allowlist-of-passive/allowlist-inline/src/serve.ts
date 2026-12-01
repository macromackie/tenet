const INLINE = new Set(['image/gif', 'image/jpeg', 'image/png']);

export function serve(bytes: Uint8Array, type: string): Response {
  return new Response(bytes, {
    headers: {
      'content-disposition': INLINE.has(type) ? 'inline' : 'attachment',
      'content-type': type,
      'x-content-type-options': 'nosniff',
    },
  });
}
