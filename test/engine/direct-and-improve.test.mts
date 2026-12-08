/** Tests for `require`, `ask`, `fix`, `--private` mode, and `improve` funnel + budget handling. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { deriveClauseId, hashText } from 'tenet/contracts';
import type { Event } from 'tenet/protocol';
import {
  buildContractFiles,
  buildTestEnvironment,
  createFakeRunner,
  createProgressRecorder,
  exitCode,
  makeProject,
  openTestEngine,
  readProjectFile,
  runTestCheck,
} from './support/index.mts';

const AUTH_SENTENCE = 'Auth checks every request token.';
const AUTH_CLAUSE = deriveClauseId({ sentence: AUTH_SENTENCE });
const ORIGINAL_SRC = 'export const ok = false;\n';

function buildFixPatchEvents(): readonly Event[] {
  return [
    {
      accepted_by: ['script'],
      diff: '--- a\n+++ b\n',
      event: 'patch',
      files: [
        { content: 'export const ok = true;\n', original: hashText({ text: ORIGINAL_SRC }), path: 'src/auth.ts' },
        { content: 'export const helper = 1;\n', original: null, path: 'src/new.ts' },
        { content: 'overwrite attempt\n', original: hashText({ text: 'stale content' }), path: 'src/dirty.ts' },
      ],
      fixes: [{ clause: AUTH_CLAUSE, contract: 'auth' }],
    },
    { cost_usd: 0.03, event: 'done', ok: true, requests: 1 },
  ];
}

function buildPrivateScanEvents(): readonly Event[] {
  return [
    {
      change: {
        create: {
          clauses: [],
          description: 'Tree write refused.',
          dir: '.contracts/tree-bad',
          governs: ['src/**'],
          name: 'tree-bad',
          title: 'Tree bad',
        },
      },
      event: 'contract',
      name: 'tree-bad',
    },
    {
      change: {
        create: {
          clauses: [],
          description: 'Private write allowed.',
          dir: '.tenet/private/.contracts/priv-ok',
          governs: ['src/**'],
          name: 'priv-ok',
          title: 'Priv ok',
        },
      },
      event: 'contract',
      name: 'priv-ok',
    },
    { cost_usd: 0.01, event: 'done', ok: true, requests: 1 },
  ];
}

type RootInput = Readonly<{ root: string }>;

async function checkUnsignedRequireCode({ root }: RootInput): Promise<Option.Option<string>> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const unsignedEnv = buildTestEnvironment({ withoutPerson: true });
  const unsignedEngine = await openTestEngine({ environment: unsignedEnv, start: root });
  const unsignedReq = await unsignedEngine.require({ sentence: 'Must audit.', signal: controller.signal, sink: progress.sink });

  return Option.fromUndefinedOr(unsignedReq.failure?.code);
}

function buildAskEvents(): readonly Event[] {
  return [
    { change: { add_clause: { sentence: 'Sneaky edit.', source: { type: 'observed' } } }, event: 'contract', name: 'auth' },
    { clauses: [AUTH_CLAUSE], contract: 'auth', event: 'answer', evidence: [], text: 'Yes, token is checked.', verdict: 'yes' },
    { cost_usd: 0.01, event: 'done', ok: true, requests: 1 },
  ];
}

async function runAskAndRequireChecks({ root }: RootInput): Promise<readonly Option.Option<string>[]> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const events = buildAskEvents();
  const askFake = createFakeRunner({ events });
  const engine = await openTestEngine({ runner: askFake.runner, start: root });
  const outsideReq = await engine.require({ path: '../outside.ts', sentence: 'Must audit.', signal: controller.signal, sink: progress.sink });
  const unknownAsk = await engine.runAsk({ contract: 'missing', signal: controller.signal, sink: progress.sink });
  const askReport = await engine.runAsk({ contract: 'auth', question: 'Does it check?', signal: controller.signal, sink: progress.sink });

  return [
    Option.fromUndefinedOr(outsideReq.failure?.code),
    Option.fromUndefinedOr(unknownAsk.failure?.code),
    Option.fromUndefinedOr(askReport.failure?.code),
    Option.fromUndefinedOr(askReport.answer?.text),
  ];
}

async function checkRequireAndAskGuards(context: TestContext): Promise<void> {
  const authFiles = buildContractFiles({ clauses: [{ sentence: AUTH_SENTENCE }], governs: 'src/**', name: 'auth' });
  const root = await makeProject({ context, files: { ...authFiles, 'src/auth.ts': 'export const ok = true;\n' } });
  const unsignedCode = await checkUnsignedRequireCode({ root });
  const rest = await runAskAndRequireChecks({ root });
  const actual = [unsignedCode, ...rest].map((item) => Option.getOrElse(item, () => ''));

  assert.deepEqual(actual, ['no_git_name', 'target', 'unknown_contract', 'protocol', 'Yes, token is checked.']);
}

async function seedViolationAndRunFix({ root }: RootInput): Promise<void> {
  await runTestCheck({
    events: [
      {
        by: 'script',
        clause: AUTH_CLAUSE,
        contract: 'auth',
        cost_usd: 0,
        event: 'clause',
        findings: [{ label: 'returns false', line: 1, path: 'src/auth.ts' }],
        state: 'violated',
      },
      { cost_usd: 0, event: 'done', ok: true, requests: 0 },
    ],
    includeAll: true,
    root,
  });
}

async function readFixFileResults({ root }: RootInput): Promise<readonly [string, string, string]> {
  const updatedAuth = await readProjectFile({ path: 'src/auth.ts', root });
  const createdNew = await readProjectFile({ path: 'src/new.ts', root });
  const untouchedDirty = await readProjectFile({ path: 'src/dirty.ts', root });

  return [
    Option.getOrElse(updatedAuth, () => ''),
    Option.getOrElse(createdNew, () => ''),
    Option.getOrElse(untouchedDirty, () => ''),
  ];
}

async function runEmptyFixCheck({ root }: RootInput): Promise<readonly [number, Option.Option<string>]> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const noFixFake = createFakeRunner();
  const noFixEngine = await openTestEngine({ runner: noFixFake.runner, start: root });
  const emptyFix = await noFixEngine.runFix({ signal: controller.signal, sink: progress.sink });
  const firstNext = Option.fromUndefinedOr(emptyFix.next[0]?.command);

  return [noFixFake.calls.length, firstNext];
}

async function runFixWithPatch({ root }: RootInput): Promise<readonly [readonly (readonly [string, string])[], boolean]> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const events = buildFixPatchEvents();
  const fixFake = createFakeRunner({ events });
  const fixEngine = await openTestEngine({ runner: fixFake.runner, start: root });
  const fixReport = await fixEngine.runFix({ signal: controller.signal, sink: progress.sink });
  const outcomes = fixReport.patch?.files.map((file) => [file.path, file.outcome] as const) ?? [];
  const suggestsCheck = fixReport.next.some((step) => step.command === 'tenet check');

  return [outcomes, suggestsCheck];
}

async function checkFixAppliesUnchangedCreatesNewAndLeavesModifiedAlone(context: TestContext): Promise<void> {
  const authFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/a.sh', exam: { settledBy: 'script' }, sentence: AUTH_SENTENCE }],
    governs: 'src/**',
    name: 'auth',
  });

  const root = await makeProject({
    context,
    files: { ...authFiles, 'src/auth.ts': ORIGINAL_SRC, 'src/dirty.ts': 'export const dirty = 2;\n' },
  });

  const [noFixCalls, emptyNextOption] = await runEmptyFixCheck({ root });
  const emptyNext = Option.getOrElse(emptyNextOption, () => '');

  await seedViolationAndRunFix({ root });

  const [outcomes, suggestsCheck] = await runFixWithPatch({ root });
  const [authText, newText, dirtyText] = await readFixFileResults({ root });

  assert.deepEqual(
    [noFixCalls, emptyNext, outcomes, authText, newText, dirtyText, suggestsCheck],
    [
      0,
      'tenet check',
      [['src/auth.ts', 'applied'], ['src/new.ts', 'created'], ['src/dirty.ts', 'left_alone']],
      'export const ok = true;\n',
      'export const helper = 1;\n',
      'export const dirty = 2;\n',
      true,
    ],
  );
}

async function runImproveChecks({ root }: RootInput): Promise<readonly unknown[]> {
  const improve = await runTestCheck({
    budgetUsd: 1,
    events: [
      { bugs_confirmed: 1, candidates: 3, clauses_passed: 2, event: 'funnel', fixes_kept: 1, pieces_visited: 4 },
      { cost_usd: 2, event: 'done', ok: true, requests: 5 },
    ],
    includeAll: true,
    mode: 'improve',
    root,
  });

  const dup = await runTestCheck({
    events: [
      { bugs_confirmed: 0, candidates: 0, clauses_passed: 0, event: 'funnel', fixes_kept: 0, pieces_visited: 1 },
      { bugs_confirmed: 0, candidates: 0, clauses_passed: 0, event: 'funnel', fixes_kept: 0, pieces_visited: 1 },
      { cost_usd: 0.01, event: 'done', ok: true, requests: 1 },
    ],
    includeAll: true,
    mode: 'improve',
    root,
  });

  const improveExit = exitCode({ report: improve.report });

  return [
    improve.report.funnel?.bugs_confirmed,
    improve.report.funnel?.budget_usd,
    improve.report.contracts[0]?.clauses[0]?.reason,
    improveExit,
    dup.report.failure?.code,
  ];
}

async function checkPrivateModeAndImproveFunnelAndBudget(context: TestContext): Promise<void> {
  const authFiles = buildContractFiles({
    clauses: [{ exam: { settledBy: 'reading' }, sentence: AUTH_SENTENCE }],
    governs: 'src/**',
    name: 'auth',
  });

  const root = await makeProject({
    context,
    files: { ...authFiles, 'src/auth.ts': 'export const ok = true;\n', 'tenet.toml': '[pack]\nuse = []\n' },
  });

  const privEvents = buildPrivateScanEvents();
  const priv = await runTestCheck({ events: privEvents, isPrivate: true, mode: 'scan', root });
  const treeDoc = await readProjectFile({ path: '.contracts/tree-bad/CONTRACT.md', root });
  const privDoc = await readProjectFile({ path: '.tenet/private/.contracts/priv-ok/CONTRACT.md', root });
  const improveValues = await runImproveChecks({ root });
  const missingTree = Option.isNone(treeDoc);
  const hasPrivDoc = Option.isSome(privDoc);

  assert.deepEqual(
    [priv.report.failure?.code, missingTree, hasPrivDoc, ...improveValues],
    ['protocol', true, true, 1, 1, 'budget', 2, 'worker_broken'],
  );
}

void describe('engine require, ask, fix, private mode, and improve', () => {
  void it('enforces unsigned/path/unknown-contract guards and forbids ask from editing contracts', async (context) =>
    await checkRequireAndAskGuards(context));
  void it('applies unchanged files, creates new files, and leaves modified files alone in tenet fix', async (context) =>
    await checkFixAppliesUnchangedCreatesNewAndLeavesModifiedAlone(context));
  void it('enforces --private directory placement, improve funnel uniqueness, and spent-budget marking', async (context) =>
    await checkPrivateModeAndImproveFunnelAndBudget(context));
});
