/** Tests for `tenet.toml` parsing, validation, settings resolution, and project root discovery. */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import {
  type Config,
  CONFIG_FILE,
  findProjectRoot,
  type Overrides,
  parseConfig,
  readConfig,
  resolveSettings,
} from 'tenet/contracts';
import { makeProject } from '../sandbox/index.mts';
import { readCoreFixture } from './support/index.mts';

const SPEC_TOML = `[models]
keeper = "deepseek/deepseek-v4.1-flash-1017"
lead = "anthropic/claude-sonnet-5.5"
examiner = "openai/gpt-6.2-sol"

[budget]
usd = 5.0

[fixed]
suite = "npm test"
surface = ["src/**"]
reshape = "off"

[[exempt]]
path = "packages/legacy/**"
reason = "Generated client."
`;

type ParseSpecInput = Readonly<{ text: string }>;

function createDefaultOverrides(): Overrides {
  return {
    budgetUsd: Option.none(),
    examiner: Option.none(),
    isPrivate: false,
    keeper: Option.none(),
    lead: Option.none(),
  };
}

function parseValidConfig({ text }: ParseSpecInput): Config {
  const parsed = parseConfig({ text });

  return Result.getOrThrow(parsed);
}

async function checkSpecSettingsMatchProtocolFixture(): Promise<void> {
  const fixtureText = await readCoreFixture({ relativePath: 'protocol/fixtures/requests/check.json' });
  const fixture: unknown = JSON.parse(fixtureText);
  const parsed = parseValidConfig({ text: SPEC_TOML });
  const overrides = createDefaultOverrides();
  const resolvedResult = resolveSettings({ config: parsed, overrides });
  const resolved = Result.getOrThrow(resolvedResult);

  assert.equal(typeof fixture, 'object');

  if (fixture !== null && typeof fixture === 'object' && 'settings' in fixture) {
    assert.deepEqual(resolved, fixture.settings);
  }
}

function checkOverridesApply(): void {
  const parsed = parseValidConfig({ text: SPEC_TOML });
  const budgetUsd = Option.some(12.5);
  const keeper = Option.some('override/keeper');
  const overrides = { ...createDefaultOverrides(), budgetUsd, isPrivate: true, keeper };
  const resolvedResult = resolveSettings({ config: parsed, overrides });
  const resolved = Result.getOrThrow(resolvedResult);

  assert.deepEqual([resolved.budget_usd, resolved.models.keeper, resolved.private], [12.5, 'override/keeper', true]);
}

function checkConfigErrorsWithExactLines(): void {
  const badKey = parseConfig({ text: '[models]\nkeeper = "a/b"\nextra = 1\n' });
  const badBudget = parseConfig({ text: '[budget]\nusd = -1\n' });
  const badExempt = parseConfig({ text: '[[exempt]]\npath = "/abs/**"\nreason = "bad"\n' });
  const badPack = parseConfig({ text: '[pack]\nuse = ["not-a-pack"]\n' });
  const allFailed = [badKey, badBudget, badExempt, badPack].every((item) => Result.isFailure(item));

  assert.equal(allFailed, true);

  if (Result.isFailure(badKey) && Result.isFailure(badExempt)) {
    const keyLine = Option.getOrNull(badKey.failure.line);
    const exemptLine = Option.getOrNull(badExempt.failure.line);

    assert.deepEqual([keyLine, exemptLine], [3, 2]);
  }
}

async function checkFindProjectRootAndReadConfig(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'a/b/c.txt': 'x', [CONFIG_FILE]: SPEC_TOML } });
  const nested = join(root, 'a', 'b');
  const found = await findProjectRoot({ start: nested });
  const readResult = await readConfig({ root });
  const config = Result.getOrThrow(readResult);

  const expected = parseValidConfig({ text: SPEC_TOML });

  assert.equal(found, root);
  assert.deepEqual(config, expected);
}

void describe('contracts settings', () => {
  void it('resolves the spec tenet.toml to match protocol/fixtures/requests/check.json', async () =>
    await checkSpecSettingsMatchProtocolFixture());
  void it('applies CLI overrides when resolving settings', () => checkOverridesApply());
  void it('reports config validation errors with exact 1-based line numbers', () => checkConfigErrorsWithExactLines());
  void it('finds nearest project root and reads tenet.toml', async (context) =>
    await checkFindProjectRootAndReadConfig(context));
});
