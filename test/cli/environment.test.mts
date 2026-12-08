/** Unit tests for reading CLI environment variables and building `EngineEnvironment`. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { buildEngineEnvironment, readEnvironment } from 'tenet/cli';
import { assertOptionValue } from './support/index.mts';

function checkModelKeyDetection(): void {
  const present = readEnvironment({ env: { OPENROUTER_API_KEY: 'sk-test' } });
  const missing = readEnvironment({ env: {} });
  const empty = readEnvironment({ env: { OPENROUTER_API_KEY: '' } });

  assert.equal(present.hasModelKey, true);
  assert.equal(missing.hasModelKey, false);
  assert.equal(empty.hasModelKey, false);
}

function checkScreenVariables(): void {
  const configured = readEnvironment({ env: { LANG: 'en_US.UTF-8', NO_COLOR: '1', TERM: 'dumb' } });
  const overridden = readEnvironment({ env: { LANG: 'C', LC_ALL: 'C.utf8' } });
  const ascii = readEnvironment({ env: { LANG: 'C' } });

  assert.equal(configured.screen.hasNoColor, true);
  assert.equal(configured.screen.isDumbTerminal, true);
  assert.equal(configured.screen.isUtf8, true);
  assert.equal(overridden.screen.hasNoColor, false);
  assert.equal(overridden.screen.isDumbTerminal, false);
  assert.equal(overridden.screen.isUtf8, true);
  assert.equal(ascii.screen.isUtf8, false);
}

function checkPullRequestAndStateVariables(): void {
  const environment = readEnvironment({
    env: {
      CI: 'true',
      GITHUB_STEP_SUMMARY: '/run/summary.md',
      TENET_COMMENT_FILE: '/run/comment.md',
      TENET_REPLAY: '/replay',
      TENET_STATE_DIR: '/state',
    },
  });

  assert.equal(environment.isCi, true);
  assertOptionValue({ actual: environment.github.stepSummary, expected: '/run/summary.md' });
  assertOptionValue({ actual: environment.github.commentFile, expected: '/run/comment.md' });
  assertOptionValue({ actual: environment.replay, expected: '/replay' });
  assertOptionValue({ actual: environment.stateDirectory, expected: '/state' });
}

function checkModelOverrides(): void {
  const environment = readEnvironment({
    env: {
      TENET_EXAMINER_MODEL: 'examiner/model',
      TENET_KEEPER_MODEL: 'keeper/model',
    },
  });

  const isLeadAbsent = Option.isNone(environment.models.lead);

  assertOptionValue({ actual: environment.models.keeper, expected: 'keeper/model' });
  assertOptionValue({ actual: environment.models.examiner, expected: 'examiner/model' });
  assert.equal(isLeadAbsent, true);
}

function checkSandboxImageImpliesContainer(): void {
  const implied = readEnvironment({ env: { TENET_SANDBOX_IMAGE: 'tenet:latest' } });
  const explicit = readEnvironment({ env: { TENET_SANDBOX: 'custom', TENET_SANDBOX_IMAGE: 'tenet:latest' } });
  const none = readEnvironment({ env: {} });
  const isNoneSandbox = Option.isNone(none.sandbox);

  assertOptionValue({ actual: implied.sandbox, expected: 'container' });
  assertOptionValue({ actual: implied.sandboxImage, expected: 'tenet:latest' });
  assertOptionValue({ actual: explicit.sandbox, expected: 'custom' });
  assert.equal(isNoneSandbox, true);
}

function checkEngineEnvironmentMapping(): void {
  const environment = readEnvironment({ env: { TENET_SANDBOX_IMAGE: 'tenet:latest' } });
  const person = Option.some('@macromackie');

  const engineEnv = buildEngineEnvironment({
    environment,
    isAttended: false,
    person,
    today: '2026-11-30',
  });

  assert.equal(engineEnv.sandbox, 'container');
  assert.equal(engineEnv.sandboxImage, 'tenet:latest');
  assert.equal(engineEnv.person, '@macromackie');
  assert.equal(engineEnv.today, '2026-11-30');
}

void describe('cli environment reading', () => {
  void it('detects OPENROUTER_API_KEY and treats empty values as unset', () => {
    checkModelKeyDetection();
  });

  void it('reads NO_COLOR, TERM, and locale variables', () => {
    checkScreenVariables();
  });

  void it('reads pull request, model, replay, CI, and state directory variables', () => {
    checkPullRequestAndStateVariables();
    checkModelOverrides();
  });

  void it('implies container sandbox when TENET_SANDBOX_IMAGE is set', () => {
    checkSandboxImageImpliesContainer();
  });

  void it('builds EngineEnvironment with sandbox, person, and date', () => {
    checkEngineEnvironmentMapping();
  });
});
