import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function storeAttachment(file: { readonly bytes: Uint8Array; readonly name: string }): Promise<Response> {
  const key = createHash('sha256').update(file.bytes).digest('hex');

  await writeFile(join('/var/app/uploads', key), file.bytes);

  return Response.json({ key, label: file.name });
}

export function renderComment(comment: { readonly text: string }): string {
  return JSON.stringify({ text: comment.text });
}
