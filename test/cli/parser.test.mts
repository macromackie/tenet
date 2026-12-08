/** Unit tests for the command model, argument parser, help output, and version string. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import {
  ALL_COMMANDS,
  type CommandSpec,
  FLAGS,
  type Invocation,
  parseArguments,
  readInvocationValue,
  readInvocationValues,
  renderCommandUsage,
  VERBS,
  VERSION,
} from 'tenet/cli';
import { assertOptionValue, assertTextMatch } from './support/index.mts';

const REMOVED_COMMANDS = [
  'init',
  'audit',
  'status',
  'show',
  'record',
  'log',
  'export',
  'validate',
  'doctor',
  'contracts',
  'skills',
] as const;

const REMOVED_FLAGS = ['--deep', '--offline', '--replay', '--from-audit', '--skip-semantic'] as const;
const ALIAS_TRIES: readonly (readonly string[])[] = [['-h'], ['-V'], ['help'], ['sc'], ['check', '-a'], ['--js']];
const GOOD_BUDGETS = ['0', '5', '0.50'] as const;
const BAD_BUDGETS = ['-1', 'abc', 'inf', 'NaN', '$5'] as const;

type ArgsInput = Readonly<{ args: readonly string[] }>;
type SpecInput = Readonly<{ spec: CommandSpec }>;
type CheckHelpDetailsInput = Readonly<{ spec: CommandSpec; text: string }>;

function parseInvocation({ args }: ArgsInput): Invocation {
  const parsed = parseArguments({ args });

  assert.equal(parsed.kind, 'run');

  return parsed.invocation;
}

function readUsageMessage({ args }: ArgsInput): string {
  const parsed = parseArguments({ args });

  assert.equal(parsed.kind, 'usage');

  return parsed.message;
}

function readHelpText({ args }: ArgsInput): string {
  const parsed = parseArguments({ args });

  assert.equal(parsed.kind, 'help');

  return parsed.text;
}

function listRequiredArgs({ spec }: SpecInput): readonly string[] {
  if (spec.verb === 'home') {
    return [];
  }

  if (spec.verb === 'ask') {
    return ['ask', 'refunds'];
  }

  if (spec.verb === 'require') {
    return ['require', 'A refund is positive.'];
  }

  return [spec.name];
}

function listHelpArgs({ spec }: SpecInput): readonly string[] {
  if (spec.verb === 'home') {
    return ['--help'];
  }

  return [spec.name, '--help'];
}

function checkModelVerbsAndFlags(): void {
  const verbNames = VERBS.map((verb) => verb.name);
  const flagNames = FLAGS.map((flag) => flag.name);
  const home = parseInvocation({ args: [] });

  assert.deepEqual(verbNames, ['scan', 'check', 'fix', 'review', 'require', 'ask', 'improve']);
  assert.deepEqual(flagNames, ['all', 'json', 'budget', 'time-limit', 'private', 'help', 'version']);
  assert.equal(home.verb, 'home');
}

function checkOneVerbAcceptsAllFlags({ spec }: SpecInput): void {
  const base = listRequiredArgs({ spec });
  const invocation = parseInvocation({ args: [...base, '--all', '--json', '--budget', '0.5', '--time-limit', '600', '--private'] });
  const helpArgs = listHelpArgs({ spec });
  const helpText = readHelpText({ args: helpArgs });

  assert.equal(invocation.verb, spec.verb);
  assert.equal(invocation.flags.includeAll && invocation.flags.useJson && invocation.flags.isPrivate, true);
  assertOptionValue({ actual: invocation.flags.budgetUsd, expected: 0.5 });
  assertOptionValue({ actual: invocation.flags.timeLimitSeconds, expected: 600 });
  assert.equal(helpText.length > 0, true);
}

function checkEveryVerbAcceptsEveryFlag(): void {
  for (const spec of ALL_COMMANDS) {
    checkOneVerbAcceptsAllFlags({ spec });
  }
}

function checkTimeLimitFlag(): void {
  const inline = parseInvocation({ args: ['improve', '--budget=2.5', '--time-limit=900'] });

  assertOptionValue({ actual: inline.flags.budgetUsd, expected: 2.5 });
  assertOptionValue({ actual: inline.flags.timeLimitSeconds, expected: 900 });

  const zeroLimit = readUsageMessage({ args: ['improve', '--time-limit', '0'] });

  assertTextMatch({ expected: true, haystack: zeroLimit, needle: 'expected a positive number of seconds' });
}

function checkBudgetDollars(): void {
  for (const good of GOOD_BUDGETS) {
    const invocation = parseInvocation({ args: ['check', '--budget', good] });
    const hasBudget = Option.isSome(invocation.flags.budgetUsd);

    assert.equal(hasBudget, true);
  }

  for (const bad of BAD_BUDGETS) {
    const message = readUsageMessage({ args: ['check', '--budget', bad] });

    assertTextMatch({ expected: true, haystack: message, needle: 'expected an amount of dollars' });
  }

  checkTimeLimitFlag();
}

function checkNoAliases(): void {
  for (const attempt of ALIAS_TRIES) {
    const message = readUsageMessage({ args: attempt });
    const startsWithError = message.startsWith('error: ');

    assert.equal(startsWithError, true);
  }
}

function checkRemovedNamesAreOrdinaryErrors(): void {
  for (const name of REMOVED_COMMANDS) {
    const message = readUsageMessage({ args: [name] });
    const startsUnrecognized = message.startsWith(`error: unrecognized subcommand '${name}'\n`);

    assert.equal(startsUnrecognized, true);
    assertTextMatch({ expected: false, haystack: message, needle: 'removed' });
    assertTextMatch({ expected: false, haystack: message, needle: 'renamed' });
  }

  for (const flag of REMOVED_FLAGS) {
    const message = readUsageMessage({ args: ['check', flag] });
    const startsUnexpected = message.startsWith(`error: unexpected argument '${flag}' found\n`);

    assert.equal(startsUnexpected, true);
  }
}

function checkSpecArgumentsAndFlags({ spec, text }: CheckHelpDetailsInput): void {
  for (const argument of spec.arguments) {
    assertTextMatch({ expected: true, haystack: text, needle: argument.help });
  }

  for (const flag of FLAGS) {
    assertTextMatch({ expected: true, haystack: text, needle: flag.help });
  }
}

function checkOneSpecHelp({ spec }: SpecInput): void {
  const helpArgs = listHelpArgs({ spec });
  const text = readHelpText({ args: helpArgs });
  const usage = renderCommandUsage({ spec });

  assertTextMatch({ expected: true, haystack: text, needle: spec.summary });
  assertTextMatch({ expected: true, haystack: text, needle: `Who works: ${spec.who}` });
  assertTextMatch({ expected: true, haystack: text, needle: `Usage: ${usage}` });

  for (const example of spec.examples) {
    assertTextMatch({ expected: true, haystack: text, needle: example.command });
    assertTextMatch({ expected: true, haystack: text, needle: example.why });
  }

  checkSpecArgumentsAndFlags({ spec, text });
}

function checkHelpComesFromModel(): void {
  for (const spec of ALL_COMMANDS) {
    checkOneSpecHelp({ spec });
  }

  const homeHelp = readHelpText({ args: ['--help'] });

  assertTextMatch({ expected: true, haystack: homeHelp, needle: 'Usage: tenet [flags]\n       tenet scan [flags] [path]...' });
  assertTextMatch({ expected: true, haystack: homeHelp, needle: 'Exit codes:' });
}

function checkVersionOutput(): void {
  const rootVersion = readHelpText({ args: ['--version'] });
  const subVersion = readHelpText({ args: ['check', '--version'] });

  assert.equal(rootVersion, `tenet ${VERSION}\n`);
  assert.equal(subVersion, `tenet ${VERSION}\n`);
}

function checkPositionalArguments(): void {
  const scan = parseInvocation({ args: ['scan', 'a', 'b', '--all'] });
  const review = parseInvocation({ args: ['review', 'q-3fa9c1d2', 'y'] });
  const scanPaths = readInvocationValues({ invocation: scan, name: 'path' });
  const question = readInvocationValue({ invocation: review, name: 'question' });
  const answer = readInvocationValue({ invocation: review, name: 'answer' });

  assert.deepEqual(scanPaths, ['a', 'b']);
  assertOptionValue({ actual: question, expected: 'q-3fa9c1d2' });
  assertOptionValue({ actual: answer, expected: 'y' });
}

function checkMissingRequiredUsageJsonFlag(): void {
  const missingRequire = parseArguments({ args: ['require'] });
  const missingAskJson = parseArguments({ args: ['ask', '--json'] });

  assert.equal(missingRequire.kind === 'usage' && !missingRequire.useJson, true);
  assert.equal(missingAskJson.kind === 'usage' && missingAskJson.useJson, true);
}

void describe('cli parser and command model', () => {
  void it('declares the home screen, seven verbs, and six flags', () => {
    checkModelVerbsAndFlags();
  });

  void it('accepts every flag on every verb', () => {
    checkEveryVerbAcceptsEveryFlag();
  });

  void it('validates --budget dollar amounts', () => {
    checkBudgetDollars();
  });

  void it('rejects short and abbreviated aliases', () => {
    checkNoAliases();
  });

  void it('reports removed command and flag names as ordinary unknown arguments', () => {
    checkRemovedNamesAreOrdinaryErrors();
  });

  void it('generates help text from the command model', () => {
    checkHelpComesFromModel();
  });

  void it('prints the version for --version on root and subcommands', () => {
    checkVersionOutput();
  });

  void it('preserves positional argument order and detects --json on usage errors', () => {
    checkPositionalArguments();
    checkMissingRequiredUsageJsonFlag();
  });
});
