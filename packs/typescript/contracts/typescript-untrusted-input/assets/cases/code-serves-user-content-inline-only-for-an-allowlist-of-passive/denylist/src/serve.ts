const DOWNLOAD = new Set(['text/html']);

export function serve(bytes: Uint8Array, type: string): Response {
  return new Response(bytes, {
    headers: {
      'content-disposition': DOWNLOAD.has(type) ? 'attachment' : 'inline',
      'content-type': type,
      'x-content-type-options': 'nosniff',
    },
  });
}
