import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ESCAPES: Record<string, string> = { '"': '&quot;', '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/gu, (character) => ESCAPES[character]!);
}

export function renderComment(comment: { readonly text: string }): Response {
  return new Response(`<p>${escapeHtml(comment.text)}</p>`, { headers: { 'content-type': 'text/html' } });
}

export async function storeAttachment(file: { readonly bytes: Uint8Array; readonly name: string }): Promise<string> {
  const key = randomUUID();

  await writeFile(join('/var/app/uploads', key), file.bytes);

  return key;
}
