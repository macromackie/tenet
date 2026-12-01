import { type FileHandle, open } from 'node:fs/promises';

async function withFile<Result>(file: string, work: (handle: FileHandle) => Promise<Result>): Promise<Result> {
  const handle = await open(file, 'r');

  try {
    return await work(handle);
  } finally {
    await handle.close();
  }
}

export async function readHeader(file: string): Promise<string> {
  return withFile(file, async (handle) => {
    const { buffer } = await handle.read({ buffer: Buffer.alloc(16), position: 0 });

    return buffer.toString('utf-8');
  });
}
