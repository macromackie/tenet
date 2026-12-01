import { open } from 'node:fs/promises';

export async function readHeader(file: string): Promise<string> {
  const handle = await open(file, 'r');
  const { buffer } = await handle.read({ buffer: Buffer.alloc(16), position: 0 });

  await handle.close();

  return buffer.toString('utf-8');
}
