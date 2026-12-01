import { extname } from 'node:path';

type Kind = 'jpeg' | 'png';

const TYPES: Record<Kind, string> = { jpeg: 'image/jpeg', png: 'image/png' };

function sniff(bytes: Uint8Array): Kind | undefined {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    return 'png';
  }

  return bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpeg' : undefined;
}

export function serve(upload: { readonly bytes: Uint8Array; readonly filename: string }): Response {
  const kind = sniff(upload.bytes);
  const name = `download${extname(upload.filename)}`;

  return new Response(upload.bytes, {
    headers: {
      'content-disposition': `attachment; filename=${JSON.stringify(name)}`,
      'content-type': kind === undefined ? 'application/octet-stream' : TYPES[kind],
    },
  });
}
