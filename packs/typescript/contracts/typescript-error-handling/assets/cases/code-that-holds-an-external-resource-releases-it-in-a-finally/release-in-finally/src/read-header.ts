import { open } from 'node:fs/promises';

export async function readHeader(file: string): Promise<string> {
  const handle = await open(file, 'r');

  try {
    const { buffer } = await handle.read({ buffer: Buffer.alloc(16), position: 0 });

    return buffer.toString('utf-8');
  } finally {
    await handle.close();
  }
}
