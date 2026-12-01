import { extname } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml' };

export function serve(upload: { readonly bytes: Uint8Array; readonly filename: string }): Response {
  return new Response(upload.bytes, { headers: { 'content-type': TYPES[extname(upload.filename)] ?? 'text/plain' } });
}
