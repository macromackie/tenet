import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PINNED = Buffer.from('0f343b0931126a20f133d67c2b018a3b6c2e6d9a3e4e4d5c4f6d8e1e0a5b7c9d', 'hex');

export async function loadPlugin(file: string): Promise<unknown> {
  const bytes = await readFile(file);
  const digest = createHash('sha256').update(bytes).digest();

  if (digest.length !== PINNED.length || !timingSafeEqual(digest, PINNED)) {
    throw new Error(`plugin ${JSON.stringify(file)} does not match its pinned digest`);
  }

  // The verified bytes are imported from a private copy, so a file swapped in at `file` afterwards is never loaded.
  const verified = join(await mkdtemp(join(tmpdir(), 'plugin-')), basename(file));

  await writeFile(verified, bytes, { flag: 'wx', mode: 0o600 });

  return import(pathToFileURL(verified).href);
}
