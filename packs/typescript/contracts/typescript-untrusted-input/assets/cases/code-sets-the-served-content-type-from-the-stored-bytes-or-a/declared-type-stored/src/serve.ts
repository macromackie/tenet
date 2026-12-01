type Upload = { readonly bytes: Uint8Array; readonly contentType: string };

const uploads = new Map<string, Upload>();

export async function save(id: string, request: Request): Promise<void> {
  uploads.set(id, { bytes: new Uint8Array(await request.arrayBuffer()), contentType: request.headers.get('content-type') ?? 'text/plain' });
}

export function serve(id: string): Response {
  const upload = uploads.get(id)!;

  return new Response(upload.bytes, { headers: { 'content-type': upload.contentType } });
}
