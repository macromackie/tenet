import { Readable } from 'node:stream';

/** Read everything a child writes on its status pipe, or nothing when it has none. */
export async function readStatus(stream: unknown): Promise<string> {
  if (!(stream instanceof Readable)) {
    return '';
  }

  const chunks: string[] = [];

  stream.setEncoding('utf-8');

  for await (const chunk of stream) {
    const text = String(chunk);

    chunks.push(text);
  }

  return chunks.join('');
}
