/** Tests for contract document frontmatter validation and exact error locations. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option, Result } from 'effect';
import { CONTRACT_FILE, parseContractDocument } from 'tenet/contracts';
import { buildSampleDocument } from './support/index.mts';

const REFUSED_FRONTMATTER_CASES = [
  { expectedLine: 2, frontmatter: 'name: Refunds\ndescription: D.\ngoverns: src/**', label: 'uppercase name' },
  { expectedLine: 2, frontmatter: 'name: ""\ndescription: D.\ngoverns: src/**', label: 'empty name' },
  { expectedLine: 1, frontmatter: 'description: D.\ngoverns: src/**', label: 'missing name' },
  { expectedLine: 3, frontmatter: 'name: refunds\ndescription: ""\ngoverns: src/**', label: 'empty description' },
  { expectedLine: 4, frontmatter: 'name: refunds\ndescription: D.\ngoverns: []', label: 'empty governs list' },
  { expectedLine: 4, frontmatter: 'name: refunds\ndescription: D.\ngoverns: /abs/**', label: 'leading slash glob' },
  { expectedLine: 5, frontmatter: 'name: refunds\ndescription: D.\ngoverns: src/**\nkind: bogus', label: 'unknown kind' },
  { expectedLine: 5, frontmatter: 'name: refunds\ndescription: D.\ngoverns: src/**\npack: not-a-pack', label: 'bad pack ref' },
  { expectedLine: 5, frontmatter: 'name: refunds\ndescription: D.\ngoverns: src/**\nextra: 1', label: 'unknown frontmatter key' },
] as const;

function checkRefusedFrontmatterCases(): void {
  for (const item of REFUSED_FRONTMATTER_CASES) {
    const text = buildSampleDocument({ frontmatter: item.frontmatter });
    const parsed = parseContractDocument({ path: CONTRACT_FILE, text });
    const isFailure = Result.isFailure(parsed);

    assert.equal(isFailure, true, item.label);

    if (Result.isFailure(parsed)) {
      const line = Option.getOrNull(parsed.failure.line);

      assert.equal(line, item.expectedLine, item.label);
    }
  }
}

function checkLongDescriptionRefused(): void {
  const longDesc = 'a'.repeat(1_025);
  const longText = buildSampleDocument({ frontmatter: `name: refunds\ndescription: ${longDesc}\ngoverns: src/**` });
  const longParsed = parseContractDocument({ path: CONTRACT_FILE, text: longText });
  const isFailure = Result.isFailure(longParsed);

  assert.equal(isFailure, true);
}

function checkValidPackAndListFrontmatter(): void {
  const packFront = 'name: refunds\ndescription: D.\ngoverns:\n  - src/**\n  - "!src/gen/**"\nkind: boundary\npack: core-packs@v1';
  const packText = buildSampleDocument({ frontmatter: packFront });
  const packParsed = parseContractDocument({ path: CONTRACT_FILE, text: packText });
  const packDoc = Result.getOrThrow(packParsed);
  const packValue = Option.getOrNull(packDoc.pack);
  const kindValue = Option.getOrNull(packDoc.kind);

  assert.deepEqual([packValue, kindValue], ['core-packs@v1', 'boundary']);
  assert.deepEqual(packDoc.governs, ['src/**', '!src/gen/**']);
}

function checkMissingTitleOrDelimiters(): void {
  const noTitle = buildSampleDocument({ body: '## A refund holds.\n\nObserved.\n' });
  const twoTitles = buildSampleDocument({ body: '# First\n\n# Second\n\n## A refund holds.\n\nObserved.\n' });
  const badDocs = ['# Refunds\n\n## A refund holds.\n\nObserved.\n', noTitle, twoTitles];

  for (const text of badDocs) {
    const parsed = parseContractDocument({ path: CONTRACT_FILE, text });
    const isFailure = Result.isFailure(parsed);

    assert.equal(isFailure, true);
  }
}

function checkZeroClausesAllowed(): void {
  const zeroClauses = buildSampleDocument({ body: '# Refunds\n\nJust prose.\n' });
  const zeroParsed = parseContractDocument({ path: CONTRACT_FILE, text: zeroClauses });
  const zeroDoc = Result.getOrThrow(zeroParsed);

  assert.equal(zeroDoc.clauses.length, 0);
}

void describe('contracts frontmatter validation', () => {
  void it('refuses every invalid frontmatter form at the exact 1-based line', () => checkRefusedFrontmatterCases());
  void it('enforces the 1024-char description limit', () => checkLongDescriptionRefused());
  void it('parses valid pack and list governs frontmatter', () => checkValidPackAndListFrontmatter());
  void it('rejects missing frontmatter delimiters and missing/duplicate title', () => checkMissingTitleOrDelimiters());
  void it('allows contracts with zero clauses', () => checkZeroClausesAllowed());
});
