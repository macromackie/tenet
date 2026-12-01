export function serve(bytes: Uint8Array, type: string): Response {
  return new Response(bytes, {
    headers: {
      'content-disposition': 'inline',
      'content-type': type,
      'x-content-type-options': 'nosniff',
    },
  });
}
