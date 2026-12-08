/** Tests for compiled governs and exemption globs against the shared `globs.json` vectors. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option, Result, Schema } from 'effect';
import {
  compileExemptions,
  compileGoverns,
  createEmptyConfig,
  isGovernedBy,
  isPackExempt,
  isPathExempt,
  isUnderContracts,
} from 'tenet/contracts';
import { readCoreFixture } from './support/index.mts';

const ExpectedOutcome = Schema.Literals(['match', 'miss', 'refused']);
const GlobList = Schema.Array(Schema.String);

const GlobVector = Schema.Struct({
  expected: ExpectedOutcome,
  globs: GlobList,
  path: Schema.String,
  rule: Schema.String,
});

type GlobVector = typeof GlobVector.Type;

const GlobVectorList = Schema.Array(GlobVector);

const GlobsFixture = Schema.Struct({
  exempt: GlobVectorList,
  governs: GlobVectorList,
});

type GlobsFixture = typeof GlobsFixture.Type;

type CheckVectorInput = Readonly<{ vector: GlobVector }>;

const decodeGlobsFixture = Schema.decodeUnknownResult(GlobsFixture, { onExcessProperty: 'error' });

async function readGlobsFixture(): Promise<GlobsFixture> {
  const text = await readCoreFixture({ relativePath: 'test/fixtures/examples/globs.json' });
  const parsed: unknown = JSON.parse(text);
  const decoded = decodeGlobsFixture(parsed);

  return Result.getOrThrow(decoded);
}

function checkOneExemptVector({ vector }: CheckVectorInput): void {
  const baseConfig = createEmptyConfig();
  const exempt = vector.globs.map((path) => ({ path, reason: 'fixture' }));
  const compiled = compileExemptions({ config: { ...baseConfig, exempt } });

  if (vector.expected === 'refused') {
    const isFailure = Result.isFailure(compiled);

    assert.equal(isFailure, true, vector.rule);

    return;
  }

  const exemptions = Result.getOrThrow(compiled);
  const matched = isPathExempt({ exemptions, path: vector.path });

  assert.equal(matched, vector.expected === 'match', vector.rule);
}

function checkOneGovernsVector({ vector }: CheckVectorInput): void {
  const compiled = compileGoverns({ globs: vector.globs });

  if (vector.expected === 'refused') {
    const isFailure = Result.isFailure(compiled);

    assert.equal(isFailure, true, vector.rule);

    return;
  }

  const governs = Result.getOrThrow(compiled);
  const matched = isGovernedBy({ governs, path: vector.path });

  assert.equal(matched, vector.expected === 'match', vector.rule);
}

async function checkGovernsVectors(): Promise<void> {
  const fixture = await readGlobsFixture();

  for (const vector of fixture.governs) {
    checkOneGovernsVector({ vector });
  }
}

async function checkExemptVectors(): Promise<void> {
  const fixture = await readGlobsFixture();

  for (const vector of fixture.exempt) {
    checkOneExemptVector({ vector });
  }
}

function buildSampleExemptions(): ReturnType<typeof compileExemptions> {
  const baseConfig = createEmptyConfig();
  const noContract = Option.none<string>();
  const lintContract = Option.some('lint');
  const noUses = Option.none<readonly string[]>();

  const pack = Option.some({
    exempt: [
      { contract: noContract, path: 'docs/**', reason: 'all packs' },
      { contract: lintContract, path: 'scripts/**', reason: 'only lint' },
    ],
    uses: noUses,
  });

  const config = { ...baseConfig, exempt: [{ path: 'vendor/**', reason: 'third party' }], pack };

  return compileExemptions({ config });
}

function checkPackExemptions(): void {
  const compiled = buildSampleExemptions();
  const exemptions = Result.getOrThrow(compiled);
  const anyContract = Option.some('any');
  const lintContract = Option.some('lint');
  const otherContract = Option.some('other');
  const noContract = Option.none<string>();

  const matches = [
    isPackExempt({ contract: anyContract, exemptions, path: 'docs/a.md' }),
    isPackExempt({ contract: lintContract, exemptions, path: 'scripts/a.sh' }),
    isPackExempt({ contract: otherContract, exemptions, path: 'scripts/a.sh' }),
    isPackExempt({ contract: noContract, exemptions, path: 'scripts/a.sh' }),
  ];

  assert.deepEqual(matches, [true, true, false, false]);
}

function checkUnderContractsHelper(): void {
  const inside = isUnderContracts({ path: '.contracts/a/CONTRACT.md' });
  const sibling = isUnderContracts({ path: 'src/.contractsx/a' });

  assert.equal(inside, true);
  assert.equal(sibling, false);
}

void describe('contracts globs and exemptions', () => {
  void it('matches every governs vector in globs.json', async () => await checkGovernsVectors());
  void it('matches every exempt vector in globs.json', async () => await checkExemptVectors());
  void it('checks global and per-contract pack exemptions', () => checkPackExemptions());
  void it('detects paths under .contracts segments', () => checkUnderContractsHelper());
});
