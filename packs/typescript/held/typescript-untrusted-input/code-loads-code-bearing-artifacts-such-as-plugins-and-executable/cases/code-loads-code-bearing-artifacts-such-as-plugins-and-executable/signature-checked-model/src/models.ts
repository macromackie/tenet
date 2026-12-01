import { verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const PUBLIC_KEY = '-----BEGIN PUBLIC KEY-----\nplaceholder\n-----END PUBLIC KEY-----';

export async function loadModel(file: string): Promise<unknown> {
  const bytes = await readFile(file);
  const signature = await readFile(`${file}.sig`);

  if (!verify('sha256', bytes, PUBLIC_KEY, signature)) {
    throw new Error(`model ${JSON.stringify(file)} has no valid signature`);
  }

  return import(pathToFileURL(file).href);
}
