/** Unit tests for CLI verb dispatch, session forwarding, help exit, and usage errors. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Effect, Option, Schema } from 'effect';
import {
  EXIT_FAILED,
  EXIT_HOLDS,
  NO_SOURCES,
  renderTerminal,
  Report,
  type Terminal,
} from 'tenet/report';
import { assertTextMatch, buildBaseReport, createDouble, executeTestRun } from './support/index.mts';

const PLAIN_TERMINAL = {
  isColorAllowed: true,
  isTerminal: false,
  isUtf8: true,
  width: 100,
} as const satisfies Terminal;

const VERB_CASES: readonly (readonly [readonly string[], string])[] = [
  [[], 'home'],
  [['scan', 'a', 'b'], 'scan ["a","b"] all=false'],
  [['check', 'refunds', '--all'], 'check ["refunds"] all=true'],
  [['fix', 'api-timeouts'], 'fix Some("api-timeouts")'],
  [['review', 'q-3fa9c1d2', 'y'], 'answer q-3fa9c1d2 y'],
  [['require', 'A refund is positive.', 'src'], 'require "A refund is positive." Some("src")'],
  [['ask', 'refunds', 'Why?'], 'ask refunds Some("Why?")'],
  [['improve', '--all'], 'improve [] all=true'],
];

async function checkHomeRunsOnlyHome(): Promise<void> {
  const double = createDouble({});
  const ran = await executeTestRun({ args: [], double });
  const base = buildBaseReport({ command: 'home' });
  const expected = renderTerminal({ report: base, sources: NO_SOURCES, terminal: PLAIN_TERMINAL });
  const { calls } = double.readLog();

  assert.equal(ran.code, EXIT_HOLDS);
  assert.deepEqual(calls, ['home']);
  assert.equal(ran.out, expected);
}

async function checkOneVerbDispatch([args, expectedCall]: readonly [readonly string[], string]): Promise<void> {
  const double = createDouble({});

  await executeTestRun({ args, double });

  const { calls } = double.readLog();

  assert.deepEqual(calls, [expectedCall]);
}

async function checkEachVerbDispatches(): Promise<void> {
  const runCases = Effect.forEach(
    VERB_CASES,
    (pair) => Effect.promise(async () => await checkOneVerbDispatch(pair)),
    { concurrency: 1 },
  );

  await Effect.runPromise(runCases);
}

async function checkAskNeverChangesContract(): Promise<void> {
  const double = createDouble({});

  await executeTestRun({ args: ['ask', 'refunds', '--all', '--private'], double });

  const { calls } = double.readLog();

  assert.deepEqual(calls, ['ask refunds None']);
}

async function checkKeyedSessionOpening(): Promise<void> {
  const keyed = createDouble({});

  await executeTestRun({
    args: ['check', '--private', '--budget', '2.5'],
    double: keyed,
    env: { OPENROUTER_API_KEY: 'sk-test' },
  });

  const { opened } = keyed.readLog();
  const isOpened = Option.isSome(opened);

  assert.equal(isOpened, true);

  if (Option.isSome(opened)) {
    assert.deepEqual(opened.value, {
      budgetUsd: 2.5,
      environment: {
        hasModelKey: true,
        isAttended: false,
        models: {},
        person: '@macromackie',
        today: '2026-11-30',
      },
      isPrivate: true,
      start: '/nowhere/my-app',
    });
  }
}

async function checkPlainSessionOpening(): Promise<void> {
  const unkeyed = createDouble({});

  await executeTestRun({ args: ['check'], double: unkeyed });

  const { opened } = unkeyed.readLog();
  const isOpened = Option.isSome(opened);

  assert.equal(isOpened, true);

  if (Option.isSome(opened)) {
    assert.equal(opened.value.budgetUsd, undefined);
    assert.equal(opened.value.isPrivate, false);
    assert.equal(opened.value.environment.hasModelKey, false);
  }
}

async function checkUnknownSubcommandExits3(): Promise<void> {
  const double = createDouble({});
  const unknown = await executeTestRun({ args: ['audit'], double });
  const { opened } = double.readLog();
  const isUnopened = Option.isNone(opened);
  const startsUnrecognized = unknown.error.startsWith("error: unrecognized subcommand 'audit'");

  assert.equal(unknown.code, EXIT_FAILED);
  assert.equal(unknown.out, '');
  assert.equal(startsUnrecognized, true);
  assert.equal(isUnopened, true);
}

const decodeReportSchema = Schema.decodeUnknownPromise(Report, { onExcessProperty: 'error' });

async function checkUsageJsonFailure(): Promise<void> {
  const double = createDouble({});
  const jsonUsage = await executeTestRun({ args: ['check', '--json', '--offline'], double });
  const parsed: unknown = JSON.parse(jsonUsage.out);
  const decoded = await decodeReportSchema(parsed);

  assert.equal(jsonUsage.code, EXIT_FAILED);
  assert.equal(decoded.failure?.code, 'usage');
}

async function checkHelpGoesToStdoutAndExits0(): Promise<void> {
  const double = createDouble({});
  const ran = await executeTestRun({ args: ['check', '--help'], double });

  assert.equal(ran.code, EXIT_HOLDS);
  assertTextMatch({ expected: true, haystack: ran.out, needle: 'Usage: tenet check [flags] [target]...' });
  assert.equal(ran.error, '');
}

void describe('cli verb dispatch, session forwarding, and usage errors', () => {
  void it('runs only home on bare tenet', async () => {
    await checkHomeRunsOnlyHome();
  });

  void it('dispatches every verb with its positional arguments and flags', async () => {
    await checkEachVerbDispatches();
  });

  void it('runs only ask on tenet ask', async () => {
    await checkAskNeverChangesContract();
  });

  void it('forwards flags and session metadata to open', async () => {
    await checkKeyedSessionOpening();
    await checkPlainSessionOpening();
  });

  void it('exits 3 without opening operations on usage errors and emits JSON with --json', async () => {
    await checkUnknownSubcommandExits3();
    await checkUsageJsonFailure();
  });

  void it('prints --help to stdout and exits 0', async () => {
    await checkHelpGoesToStdoutAndExits0();
  });
});
