/** Verifies 100% byte-for-byte parity with the committed `docs/reference/cli.{json,md}` files. */
import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { env } from 'node:process';
import { describe, it } from 'node:test';
import { renderReferenceJson, renderReferenceMarkdown } from './reference/index.mts';

const REFERENCE_DIR = resolve(import.meta.dirname, '../../docs/reference');
const JSON_PATH = resolve(REFERENCE_DIR, 'cli.json');
const MARKDOWN_PATH = resolve(REFERENCE_DIR, 'cli.md');
const SHOULD_BLESS = env['TENET_BLESS'] === '1';

async function checkJsonReferenceMatchesCommitted(): Promise<void> {
  const rendered = renderReferenceJson();

  if (SHOULD_BLESS) {
    await writeFile(JSON_PATH, rendered, 'utf-8');

    return;
  }

  const committed = await readFile(JSON_PATH, 'utf-8');

  assert.equal(rendered, committed);
}

async function checkMarkdownReferenceMatchesCommitted(): Promise<void> {
  const rendered = renderReferenceMarkdown();

  if (SHOULD_BLESS) {
    await writeFile(MARKDOWN_PATH, rendered, 'utf-8');

    return;
  }

  const committed = await readFile(MARKDOWN_PATH, 'utf-8');

  assert.equal(rendered, committed);
}

void describe('cli published reference parity', () => {
  void it('matches docs/reference/cli.json byte-for-byte', async () => {
    await checkJsonReferenceMatchesCommitted();
  });

  void it('matches docs/reference/cli.md byte-for-byte', async () => {
    await checkMarkdownReferenceMatchesCommitted();
  });
});
