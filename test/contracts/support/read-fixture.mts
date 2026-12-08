/** Reading fixture files relative to `workspaces/core/`. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Input of `readCoreFixture`. */
type ReadCoreFixtureInput = Readonly<{ relativePath: string }>;

const CORE_DIR = new URL('../../../', import.meta.url);
const REPO_URL = new URL('../../../../../', import.meta.url);
const REPO_RAW_PATH = fileURLToPath(REPO_URL);

/** Absolute filesystem path to the repository root (`/Users/scott/tenet-factory` or checkout root). */
export const REPO_ROOT = resolve(REPO_RAW_PATH);

/** Reads a UTF-8 fixture file located under `workspaces/core/<relativePath>`. */
export async function readCoreFixture({ relativePath }: ReadCoreFixtureInput): Promise<string> {
  const url = new URL(relativePath, CORE_DIR);

  return await readFile(url, 'utf-8');
}
