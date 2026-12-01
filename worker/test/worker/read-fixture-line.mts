/** Reading a shared fixture as one request line. */
import { readFile } from 'node:fs/promises';

const FIXTURES = new URL('../../../protocol/fixtures/', import.meta.url);

/** Input of `readFixtureLine`. */
type ReadFixtureLineInput = { readonly path: string };

/** Reads a fixture file under `workspaces/core/protocol/fixtures/` as one request line. */
export async function readFixtureLine({ path }: ReadFixtureLineInput): Promise<string> {
  const location = new URL(path, FIXTURES);
  const text = await readFile(location, 'utf-8');
  const value: unknown = JSON.parse(text);
  const line = JSON.stringify(value);

  return `${line}\n`;
}
