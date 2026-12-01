/** Reading the shared protocol fixtures that the CLI tests against too. */
import { readdir, readFile } from 'node:fs/promises';

/** The shared fixtures folder, `workspaces/core/protocol/fixtures/`. */
const FIXTURES = new URL('../../../protocol/fixtures/', import.meta.url);

/** One parsed fixture value, named by its file and line. */
export type Fixture = { readonly name: string; readonly value: unknown };

/** Input of `readFixtures`. */
type ReadFixturesInput = { readonly folder: string };

/** Input of `splitFixture`. */
type SplitFixtureInput = { readonly name: string; readonly text: string };

/** Parses a fixture file: one value for a `.json` file, and one per line for a `.jsonl` file. */
function splitFixture({ name, text }: SplitFixtureInput): readonly Fixture[] {
  if (!name.endsWith('.jsonl')) {
    const value: unknown = JSON.parse(text);

    return [{ name, value }];
  }

  const lines = text.split('\n').filter((line) => line.length > 0);
  const numbered = [...lines.entries()];

  return numbered.map(([index, line]): Fixture => {
    const value: unknown = JSON.parse(line);
    const number = String(index + 1);

    return { name: `${name}:${number}`, value };
  });
}

/** Reads every fixture in a folder of `workspaces/core/protocol/fixtures/`, or one file of it. */
export async function readFixtures({ folder }: ReadFixturesInput): Promise<readonly Fixture[]> {
  const directory = new URL(`${folder}/`, FIXTURES);
  const names = await readdir(directory);
  const fixtures: Fixture[] = [];

  for (const name of names.toSorted()) {
    const location = new URL(name, directory);
    // oxlint-disable-next-line no-await-in-loop -- A fixture folder holds a few small files, so reading them in turn keeps the order plain.
    const text = await readFile(location, 'utf-8');
    const parsed = splitFixture({ name, text });

    fixtures.push(...parsed);
  }

  return fixtures;
}
