/** Tests for vocabulary: problems, names, pack refs, slugs, and BLAKE3 hashes. */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import {
  attachHelp,
  attachLocation,
  createProblem,
  deriveClauseId,
  deriveQuestionId,
  formatProblem,
  hashFiles,
  hashOptionalFile,
  hashSet,
  hashText,
  isContractName,
  isPackRef,
} from 'tenet/contracts';
import { makeProject } from '../sandbox/index.mts';

const EMPTY_HASH = 'blake3:af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262';
const ABC_HASH = 'blake3:6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85';

function checkProblemFormatting(): void {
  const base = createProblem({ message: 'missing name', path: '.contracts/a/CONTRACT.md' });
  const column = Option.some(7);
  const located = attachLocation({ column, line: 3, problem: base });
  const withHelp = attachHelp({ help: 'Add a name field.', problem: located });
  const baseText = formatProblem({ problem: base });
  const locatedText = formatProblem({ problem: located });
  const helpText = Option.getOrNull(withHelp.help);

  assert.equal(baseText, '".contracts/a/CONTRACT.md": missing name');
  assert.equal(locatedText, '".contracts/a/CONTRACT.md:3:7": missing name');
  assert.equal(helpText, 'Add a name field.');
}

function checkValidNames(): void {
  const validNames = ['refunds', 'contract-format', 'a0'];
  const invalidNames = ['', 'Refunds', '-lead', 'trail-', 'two--dashes'];

  for (const name of validNames) {
    const isValid = isContractName({ name });

    assert.equal(isValid, true);
  }

  for (const name of invalidNames) {
    const isValid = isContractName({ name });

    assert.equal(isValid, false);
  }
}

function checkPackRefs(): void {
  const validRefs = ['rust-packs@v1.2.0', 'core@1'];
  const invalidRefs = ['acme', 'acme/repo@v1', 'rust-packs@', '@1.0', 'rust-packs@a b'];

  for (const value of validRefs) {
    const isValid = isPackRef({ value });

    assert.equal(isValid, true);
  }

  for (const value of invalidRefs) {
    const isValid = isPackRef({ value });

    assert.equal(isValid, false);
  }
}

function checkQuestionAndClauseIds(): void {
  const clauseId = deriveClauseId({ sentence: 'A refund never exceeds its charge.' });

  const questionId = deriveQuestionId({
    clause: 'refund-cap',
    kind: 'behavior_change',
    text: 'Does a partial refund allow retries?',
  });

  assert.equal(clauseId, 'a-refund-never-exceeds-its-charge');
  assert.match(questionId, /^q-[0-9a-f]{8}$/v);
}

function checkTextHashes(): void {
  const textHash = hashText({ text: 'abc' });
  const emptyHash = hashText({ text: '' });
  const lfHash = hashText({ text: 'a\nb\n' });
  const crlfHash = hashText({ text: 'a\r\nb\r\n' });

  assert.equal(textHash, ABC_HASH);
  assert.equal(emptyHash, EMPTY_HASH);
  assert.notEqual(lfHash, crlfHash);
}

async function checkMissingOptionalFile(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'a.txt': 'abc' } });
  const missingPath = join(root, 'missing.txt');
  const missingResult = await hashOptionalFile({ path: missingPath });
  const maybeHash = Result.getOrThrow(missingResult);
  const isAbsent = Option.isNone(maybeHash);

  assert.equal(isAbsent, true);
}

async function checkHashFilesSetOrder(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'a.txt': 'abc', 'sub/b.txt': '' } });
  const firstOrder = await hashFiles({ files: ['sub/b.txt', 'a.txt'], root });
  const secondOrder = await hashFiles({ files: ['a.txt', 'sub/b.txt'], root });

  const expectedHashes = new Map([
    ['a.txt', ABC_HASH],
    ['sub/b.txt', EMPTY_HASH],
  ]);

  const firstHash = Result.getOrThrow(firstOrder);
  const secondHash = Result.getOrThrow(secondOrder);
  const expectedHash = hashSet({ hashes: expectedHashes });

  assert.equal(firstHash, secondHash);
  assert.equal(firstHash, expectedHash);
}

void describe('contracts vocabulary', () => {
  void it('formats problems with path, line, column, and help', () => checkProblemFormatting());
  void it('validates contract names', () => checkValidNames());
  void it('validates pack references', () => checkPackRefs());
  void it('derives clause ids and question ids', () => checkQuestionAndClauseIds());
  void it('hashes text and preserves CRLF', () => checkTextHashes());
  void it('returns none for missing optional files', async (context) => await checkMissingOptionalFile(context));
  void it('hashes a sorted set of project files deterministically', async (context) =>
    await checkHashFilesSetOrder(context));
});
