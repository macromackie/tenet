import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FOLDER = '/var/app/plugins';

export async function loadPlugins(): Promise<unknown[]> {
  const names = await readdir(FOLDER);

  return Promise.all(names.map((name) => import(pathToFileURL(join(FOLDER, name)).href)));
}
