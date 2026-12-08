/** Tests for `applyContractChange` and `writeContractChange`. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import {
  applyContractChange,
  CONTRACT_FILE,
  type ContractChange,
  parseContractDocument,
  writeContractChange,
} from 'tenet/contracts';
import { makeProject } from '../sandbox/index.mts';
import { buildSampleDocument, readCoreFixture } from './support/index.mts';

const REAL_DOCUMENTS = [
  'clause-state',
  'contract-format',
  'core-boundaries',
  'gate',
  'keepers',
  'packs',
  'refunds',
] as const;

type ApplyEditInput = Readonly<{ change: ContractChange; text: string }>;

function applyEdit({ change, text }: ApplyEditInput): string {
  const existing = Option.some(text);
  const edited = applyContractChange({ change, path: CONTRACT_FILE, text: existing });

  return Result.getOrThrow(edited);
}

async function checkNoOpEditsPreserveBytes(): Promise<void> {
  for (const name of REAL_DOCUMENTS) {
    const relativePath = `test/fixtures/documents/${name}/${CONTRACT_FILE}`;
    // oxlint-disable-next-line no-await-in-loop -- Fixed small fixture list verified sequentially.
    const text = await readCoreFixture({ relativePath });
    const parsed = parseContractDocument({ path: relativePath, text });
    const doc = Result.getOrThrow(parsed);
    const existing = Option.some(text);

    const sameGoverns = applyContractChange({
      change: { set_governs: { governs: doc.governs } },
      path: relativePath,
      text: existing,
    });

    const rendered = Result.getOrThrow(sameGoverns);

    assert.equal(rendered, text, `${name} set_governs`);
  }
}

async function checkCreateMatchesRefundsFixture(): Promise<void> {
  const path = `test/fixtures/documents/refunds/${CONTRACT_FILE}`;
  const expected = await readCoreFixture({ relativePath: path });
  const missing = Option.none<string>();

  const created = applyContractChange({
    change: {
      create: {
        clauses: [
          { prose: '', sentence: 'A refund never exceeds its charge.', source: { by: '@macromackie', on: '2026-11-30', type: 'stated' } },
          { prose: '', sentence: 'Refunding twice with the same request id changes nothing.', source: { from: 'the doc comment on `refund()`', type: 'derived' } },
          { prose: '', sentence: 'An empty batch returns an empty result.', source: { type: 'observed' } },
        ],
        description: 'What must stay true of refunds in the billing package.',
        dir: '.contracts/refunds',
        governs: ['src/refunds/**'],
        kind: 'function',
        name: 'refunds',
        title: 'Refunds',
      },
    },
    path,
    text: missing,
  });

  const rendered = Result.getOrThrow(created);

  assert.equal(rendered, expected);
}

function checkAddReplaceAndDropClauses(): void {
  const initial = buildSampleDocument({});

  const added = applyEdit({
    change: { add_clause: { prose: 'Extra context.', sentence: 'A second clause holds.', source: { type: 'observed' } } },
    text: initial,
  });

  const replaced = applyEdit({
    change: {
      replace_clause: {
        id: 'a-second-clause-holds',
        sentence: 'A renamed clause holds.',
        source: { by: '@scott', on: '2026-12-01', type: 'stated' },
      },
    },
    text: added,
  });

  const dropped = applyEdit({ change: { drop_clause: { id: 'a-renamed-clause-holds' } }, text: replaced });

  assert.equal(dropped, initial);
}

function checkSetGovernsListAndRefusals(): void {
  const initial = buildSampleDocument({});
  const existing = Option.some(initial);

  const updatedResult = applyContractChange({
    change: { set_governs: { governs: ['src/**', '!src/gen/**'] } },
    path: CONTRACT_FILE,
    text: existing,
  });

  const updated = Result.getOrThrow(updatedResult);
  const parsedResult = parseContractDocument({ path: CONTRACT_FILE, text: updated });
  const parsed = Result.getOrThrow(parsedResult);

  const badGlob = applyContractChange({
    change: { set_governs: { governs: ['/bad/**'] } },
    path: CONTRACT_FILE,
    text: existing,
  });

  const isBadFailed = Result.isFailure(badGlob);

  assert.deepEqual(parsed.governs, ['src/**', '!src/gen/**']);
  assert.equal(isBadFailed, true);
}

async function checkWriteContractChange(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const directory = '.contracts/refunds';

  const written = await writeContractChange({
    change: {
      create: {
        clauses: [{ prose: '', sentence: 'A refund holds.', source: { type: 'observed' } }],
        description: 'Refund rules.',
        dir: directory,
        governs: ['src/**'],
        name: 'refunds',
        title: 'Refunds',
      },
    },
    directory,
    root,
  });

  const disk = join(root, directory, CONTRACT_FILE);
  const onDisk = await readFile(disk, 'utf-8');
  const isWritten = Result.isSuccess(written);
  const hasName = onDisk.includes('name: refunds');

  assert.deepEqual([isWritten, hasName], [true, true]);
}

void describe('contracts document edits', () => {
  void it('keeps bytes untouched on no-op set_governs across all real fixture documents', async () =>
    await checkNoOpEditsPreserveBytes());
  void it('renders create identically to the refunds fixture', async () => await checkCreateMatchesRefundsFixture());
  void it('round-trips add_clause, replace_clause, and drop_clause cleanly', () => checkAddReplaceAndDropClauses());
  void it('updates governs lists and refuses invalid globs', () => checkSetGovernsListAndRefusals());
  void it('writes changes to disk', async (context) => await checkWriteContractChange(context));
});
