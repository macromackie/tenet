/** Reading one JSON file of a recorded live run's fixture folder. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Input of `readFixture`. `fixture` is the fixture folder and `name` one JSON file in it. */
export type ReadFixtureInput = { readonly fixture: string; readonly name: string };

/** One JSON file of a fixture. */
export async function readFixture({ fixture, name }: ReadFixtureInput): Promise<unknown> {
  const path = join(fixture, name);
  const text = await readFile(path, 'utf-8');

  return JSON.parse(text);
}
