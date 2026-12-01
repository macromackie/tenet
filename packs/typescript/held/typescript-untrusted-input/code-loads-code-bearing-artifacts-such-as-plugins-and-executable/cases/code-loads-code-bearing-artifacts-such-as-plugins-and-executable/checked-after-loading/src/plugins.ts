import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const PINNED = 'placeholder-sha256-hex';

export async function loadPlugin(file: string): Promise<unknown> {
  const loaded = await import(pathToFileURL(file).href);
  const digest = createHash('sha256').update(await readFile(file)).digest('hex');

  if (digest !== PINNED) {
    throw new Error(`plugin ${JSON.stringify(file)} does not match its pinned digest`);
  }

  return loaded;
}
