/** Tests for parsing real contract documents, source lines, code fences, CRLF, and body validation. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option, Result } from 'effect';
import {
  CONTRACT_FILE,
  type Document,
  DOCUMENT_BYTES,
  parseContractDocument,
  renderContractDocument,
} from 'tenet/contracts';
import { buildSampleDocument, readCoreFixture } from './support/index.mts';

const VALID_FIXTURES = [
  'clause-state',
  'contract-format',
  'core-boundaries',
  'gate',
  'keepers',
  'packs',
  'refunds',
] as const;

const FENCED_BODY = `# Service

Intro paragraph.

## A pack clause holds.

Pack.

~~~markdown
## Not a clause heading inside tilde fence.
~~~

## A hand-written clause without a source line holds.

Hand-written prose stays intact.

\`\`\`markdown
## Not a clause heading inside backtick fence.
\`\`\`
`;

async function checkValidFixtureDocuments(): Promise<void> {
  for (const name of VALID_FIXTURES) {
    const relativePath = `test/fixtures/documents/${name}/${CONTRACT_FILE}`;
    // oxlint-disable-next-line no-await-in-loop -- Small fixed fixture list checked sequentially.
    const text = await readCoreFixture({ relativePath });
    const parsed = parseContractDocument({ path: relativePath, text });
    const doc = Result.getOrThrow(parsed);

    assert.equal(doc.name, name);
    assert.ok(doc.clauses.length > 0);
  }
}

async function checkCommandsFixtureYamlError(): Promise<void> {
  const path = `test/fixtures/documents/commands/${CONTRACT_FILE}`;
  const text = await readCoreFixture({ relativePath: path });
  const parsed = parseContractDocument({ path, text });
  const isFailure = Result.isFailure(parsed);

  assert.equal(isFailure, true);

  if (Result.isFailure(parsed)) {
    const line = Option.getOrNull(parsed.failure.line);
    const hasHelp = Option.isSome(parsed.failure.help);
    const hasAtLine = parsed.failure.message.includes('at line');

    assert.deepEqual([line, hasHelp, hasAtLine], [3, true, false]);
  }
}

async function readRefundsFixture(): Promise<Readonly<{ doc: Document; text: string }>> {
  const path = `test/fixtures/documents/refunds/${CONTRACT_FILE}`;
  const text = await readCoreFixture({ relativePath: path });
  const parsed = parseContractDocument({ path, text });
  const doc = Result.getOrThrow(parsed);

  return { doc, text };
}

async function checkRefundsFixtureSources(): Promise<void> {
  const { doc } = await readRefundsFixture();
  const kind = Option.getOrNull(doc.kind);
  const sources = doc.clauses.map((clause) => clause.source);

  assert.equal(doc.title, 'Refunds');
  assert.equal(kind, 'function');
  assert.deepEqual(doc.governs, ['src/refunds/**']);
  assert.deepEqual(sources, [
    { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    { from: 'the doc comment on `refund()`', type: 'derived' },
    { type: 'observed' },
  ]);
}

async function checkRefundsFixtureRender(): Promise<void> {
  const { doc, text } = await readRefundsFixture();
  const clauses = doc.clauses.map((clause) => ({ prose: clause.prose, sentence: clause.sentence, source: clause.source }));

  const rendered = renderContractDocument({
    create: {
      clauses,
      description: doc.description,
      dir: '.contracts/refunds',
      governs: doc.governs,
      kind: 'function',
      name: doc.name,
      title: doc.title,
    },
  });

  assert.equal(rendered, text);
}

function checkAllSourceFormsAndFences(): void {
  const text = buildSampleDocument({ body: FENCED_BODY });
  const parsed = parseContractDocument({ path: CONTRACT_FILE, text });
  const doc = Result.getOrThrow(parsed);
  const second = doc.clauses[1];
  const hasProse = second?.prose.includes('Hand-written prose stays intact.') ?? false;

  assert.equal(doc.intro, 'Intro paragraph.');
  assert.equal(doc.clauses.length, 2);
  assert.deepEqual(doc.clauses[0]?.source, { type: 'pack' });
  assert.deepEqual(second?.source, { type: 'stated' });
  assert.equal(hasProse, true);
}

function checkCrlfAccepted(): void {
  const sample = buildSampleDocument({});
  const crlf = sample.replaceAll('\n', '\r\n');
  const parsedCrlf = parseContractDocument({ path: CONTRACT_FILE, text: crlf });
  const isCrlfOk = Result.isSuccess(parsedCrlf);

  assert.equal(isCrlfOk, true);
}

function checkDuplicateClauseId(): void {
  const duplicateBody = '# Refunds\n\n## A refund holds.\n\nObserved.\n\n## a refund holds.\n\nObserved.\n';
  const duplicateText = buildSampleDocument({ body: duplicateBody });
  const duplicate = parseContractDocument({ path: CONTRACT_FILE, text: duplicateText });
  const isDupFailed = Result.isFailure(duplicate);

  assert.equal(isDupFailed, true);

  if (Result.isFailure(duplicate)) {
    const line = Option.getOrNull(duplicate.failure.line);

    assert.equal(line, 13);
  }
}

function checkSentenceAndDocumentLimits(): void {
  const sample = buildSampleDocument({});
  const tooLong = 'A'.repeat(240);
  const noDot = buildSampleDocument({ body: '# Refunds\n\n## Missing full stop\n\nObserved.\n' });
  const longSentence = buildSampleDocument({ body: `# Refunds\n\n## ${tooLong}.\n\nObserved.\n` });
  const badDocs = [noDot, longSentence, `${sample}\n<<<<<<< HEAD\n=======\n>>>>>>> main\n`, `${sample}${'x'.repeat(DOCUMENT_BYTES)}`];

  for (const text of badDocs) {
    const parsed = parseContractDocument({ path: CONTRACT_FILE, text });
    const isFailure = Result.isFailure(parsed);

    assert.equal(isFailure, true);
  }
}

void describe('contracts document parser', () => {
  void it('parses every valid fixture document in tenet-contracts', async () => await checkValidFixtureDocuments());
  void it('reports the broken YAML line for the commands fixture', async () => await checkCommandsFixtureYamlError());
  void it('parses the refunds fixture metadata and sources', async () => await checkRefundsFixtureSources());
  void it('renders the refunds fixture identically', async () => await checkRefundsFixtureRender());
  void it('handles Pack, hand-written clauses, and fenced code blocks', () => checkAllSourceFormsAndFences());
  void it('accepts CRLF line endings', () => checkCrlfAccepted());
  void it('rejects duplicate clause ids with line numbers', () => checkDuplicateClauseId());
  void it('enforces sentence punctuation, length, conflict markers, and 64 KiB cap', () =>
    checkSentenceAndDocumentLimits());
});
