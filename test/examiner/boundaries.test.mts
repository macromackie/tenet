/** Tests of what the examiner folder may import. */

import { strict as assert } from 'node:assert';
import { readdir, readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

/** The examiner folder, beside the test folder. */
const EXAMINER_DIRECTORY = new URL('../../src/examiner/', import.meta.url);

/** Every module specifier of an import or export statement. */
const SPECIFIER = /\bfrom\s+'(?<specifier>[^']+)'/gv;

/** What the examiner may import besides its own files: the protocol and the agent runtime through their index, and libraries that reach no model and start no process. */
const ALLOWED_IMPORTS: ReadonlySet<string> = new Set(['../agent/index.mts', '../protocol/index.mts', 'effect', 'node:path']);

type IsAllowedInput = { readonly specifier: string };

function isAllowed({ specifier }: IsAllowedInput): boolean {
  return ALLOWED_IMPORTS.has(specifier) || (specifier.startsWith('./') && !specifier.includes('/', 2));
}

type ListFileForbiddenInput = { readonly name: string };

/** Lists the forbidden imports of one file of the examiner. */
async function listFileForbidden({ name }: ListFileForbiddenInput): Promise<readonly string[]> {
  const fileUrl = new URL(name, EXAMINER_DIRECTORY);
  const text = await readFile(fileUrl, 'utf-8');
  const matches = [...text.matchAll(SPECIFIER)];
  const specifiers = matches.map((match) => match.groups?.['specifier'] ?? '');
  const refused = specifiers.filter((specifier) => !isAllowed({ specifier }));

  return refused.map((specifier) => `${name}: ${specifier}`);
}

/** Lists every import of the examiner outside the folders it may depend on, as `file: specifier`. */
async function listForbiddenImports(): Promise<readonly string[]> {
  const names = await readdir(EXAMINER_DIRECTORY);
  const forbidden: string[] = [];

  for (const name of names.filter((file) => file.endsWith('.mts'))) {
    // oxlint-disable-next-line no-await-in-loop -- The folder is small, so its files are read one at a time.
    const named = await listFileForbidden({ name });

    forbidden.push(...named);
  }

  return forbidden;
}

// Clause core-boundaries/each-worker-folder-imports-only-the-folders-its-row-allows
// Clause core-boundaries/only-worker-agent-sends-a-request-to-a-model-and-only-worker
void describe('examiner boundaries', () => {
  void it('imports only protocol, agent, its own files, effect and node:path', async () => {
    const forbidden = await listForbiddenImports();

    assert.deepEqual(forbidden, []);
  });
});
