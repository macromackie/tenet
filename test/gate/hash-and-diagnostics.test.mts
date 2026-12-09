/** Focused tests for `hashCandidateChecks` path/sibling scoping and `runScriptExam` error diagnostics. */

import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { hashCandidateChecks, runScriptExam } from 'tenet/gate';
import type { Case, CheckEntry, CheckRun, Contract } from 'tenet/protocol';
import { makeProject } from '../sandbox/index.mts';

const MODELS = { examiner: 'e', keeper: 'k', lead: 'l' } as const;

function buildContract(): Contract {
  return {
    clauses: [{ id: 'clause-1', line: 1, prose: '', sentence: 'Value stays non-negative.', source: { type: 'stated' } }],
    description: 'test',
    dir: '.contracts/demo',
    document: '',
    governed: ['src/app.ts'],
    governs: ['src/**'],
    kind: 'function',
    name: 'demo',
    notes: '',
    pack: null,
    receipt: null,
    scope: '',
    title: 'Demo',
  };
}

type WriteCheckFilesInput = Readonly<{ files: Readonly<Record<string, string>>; root: string }>;

async function writeCheckFiles({ files, root }: WriteCheckFilesInput): Promise<void> {
  const dir = join(root, '.contracts/demo/assets/checks');
  const libDir = join(dir, 'lib');

  await mkdir(libDir, { recursive: true });

  for (const [name, content] of Object.entries(files)) {
    const filePath = join(dir, name);

    // oxlint-disable-next-line no-await-in-loop -- Small test fixture setup writes a few files in order.
    await writeFile(filePath, content);
  }
}

/** Inline shell commands extract `checks/...`, extensionless Python/JS imports match, and `a.ts` does not match `data.ts`. */
async function checkInlineShellAndBoundaryAwareSiblings(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });
  const contract = buildContract();

  await writeCheckFiles({
    files: {
      'a.ts': 'export const unused = 1;\n',
      'data.ts': 'export const values = [1, 2];\n',
      'foo.py': 'import py_helper\nfrom . import js_note\nprint("reads data.ts")\n',
      'js_check.mjs': "import { run } from './js_helper';\nconsole.log('data.ts', run);\n",
      'js_helper.mjs': 'export const run = 1;\n',
      'lib/shared.py': 'SHARED = True\n',
      'py_helper.py': 'OK = True\n',
      'unrelated.py': 'print("unrelated")\n',
    },
    root,
  });

  const checks: readonly CheckEntry[] = [
    { files: {}, run: ['sh', '-c', 'python3 {assets}/checks/foo.py --strict'] },
    { files: {}, run: ['node', '{assets}/checks/js_check.mjs'] },
  ];

  const hashed = await hashCandidateChecks({ checks, contract, root });
  const pyFiles = Object.keys(hashed[0]?.files ?? {}).toSorted();
  const jsFiles = Object.keys(hashed[1]?.files ?? {}).toSorted();

  assert.deepEqual(pyFiles, ['checks/data.ts', 'checks/foo.py', 'checks/lib/shared.py', 'checks/py_helper.py']);
  assert.deepEqual(jsFiles, ['checks/data.ts', 'checks/js_check.mjs', 'checks/js_helper.mjs', 'checks/lib/shared.py']);
}

const GOOD_CASE: Case = { edits: [], expected: 'holds', kind: 'good', name: 'good-1', why: 'holds' };
const BUG_CASE: Case = { edits: [{ find: 'ok = 1', path: 'src/app.ts', replace: 'ok = 0' }], expected: 'violated', kind: 'bug', name: 'bug-1', why: 'breaks' };

type RunSingleChecksInput = Readonly<{ tree: { readonly case?: { readonly edits?: readonly unknown[] } } }>;
type RunSingleErrorDiagnosticInput = Readonly<{ exit: number; output: string; root: string }>;

async function runSingleErrorDiagnostic({ exit, output, root }: RunSingleErrorDiagnosticInput): Promise<string> {
  const contract = buildContract();
  const check: CheckEntry = { files: {}, run: ['cmd', 'check'] };

  async function runChecks({ tree }: RunSingleChecksInput): Promise<readonly CheckRun[]> {
    const isBug = (tree.case?.edits?.length ?? 0) > 0;

    if (!isBug) {
      return await Promise.resolve([{ clause: 'clause-1', exit: 0, findings: [], ms: 1, output: '', result: 'holds', run: check.run }]);
    }

    return await Promise.resolve([{ clause: 'clause-1', exit, findings: [], ms: 1, output, result: 'error', run: check.run }]);
  }

  const exam = await runScriptExam({
    casesHash: 'hash',
    checks: [check],
    clause: 'clause-1',
    contract,
    models: MODELS,
    root,
    runChecks,
    screened: { accepted: [GOOD_CASE, BUG_CASE], rejected: [] },
    sentence: 'Value stays non-negative.',
  });

  return exam.diagnostics?.['bug-1'] ?? '';
}

/** Classifies exit 127/126 and Go/Rust/TS compiler/panic errors without leaking raw output. */
async function checkExitCodesAndCompilerDiagnostics(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });

  const cases: readonly (readonly [number, string, RegExp])[] = [
    [127, 'sh: 1: cargo: not found', /exit 127: missing executable/v],
    [126, 'sh: 1: ./check.sh: Permission denied', /exit 126: permission denied/v],
    [101, 'error[E0425]: cannot find value `x`', /compile\/type error/v],
    [101, "thread 'main' panicked at src/lib.rs:5", /panic\/runtime error/v],
    [2, 'src/check.ts(4,1): error TS2304: Cannot find name', /compile\/type error/v],
    [1, 'cannot find package "example.com/foo"', /compile\/type error/v],
    [1, './check_test.go:12:4: undefined: Calc', /compile\/type error/v],
    [2, 'panic: runtime error: index out of range', /panic\/runtime error/v],
  ];

  for (const [exit, output, pattern] of cases) {
    // oxlint-disable-next-line no-await-in-loop -- Small table of diagnostic cases checked sequentially.
    const label = await runSingleErrorDiagnostic({ exit, output, root });

    assert.match(label, pattern);
  }
}

type BuildDroppedCheckRunInput = Readonly<{ check: CheckEntry; isBug: boolean }>;

function buildDroppedCheckRun({ check, isBug }: BuildDroppedCheckRunInput): CheckRun {
  if (isBug) {
    return { clause: 'clause-1', exit: 2, findings: [], ms: 1, output: 'SyntaxError', result: 'error', run: check.run };
  }

  return { clause: 'clause-1', exit: 1, findings: [], ms: 1, output: 'false alarm', result: 'violated', run: check.run };
}

type RunTwoChecksInput = Readonly<{ checks: readonly CheckEntry[]; tree: { readonly case?: { readonly edits?: readonly unknown[] } } }>;

async function runDroppedAndSurvivingChecks({ checks, tree }: RunTwoChecksInput): Promise<readonly CheckRun[]> {
  const isBug = (tree.case?.edits?.length ?? 0) > 0;

  const runs = checks.map((check) => {
    if (check.run[1] === 'dropped') {
      return buildDroppedCheckRun({ check, isBug });
    }

    return { clause: 'clause-1', exit: 0, findings: [], ms: 1, output: '', result: 'holds' as const, run: check.run };
  });

  return await Promise.resolve(runs);
}

/** Ignores dropped false-alarm checks when diagnosing why listed checks missed a bug. */
async function checkDiagnosticsIgnoresDroppedFalseAlarmChecks(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });
  const contract = buildContract();
  const surviving: CheckEntry = { files: {}, run: ['cmd', 'surviving'] };
  const dropped: CheckEntry = { files: {}, run: ['cmd', 'dropped'] };

  const exam = await runScriptExam({
    casesHash: 'hash',
    checks: [surviving, dropped],
    clause: 'clause-1',
    contract,
    models: MODELS,
    root,
    runChecks: runDroppedAndSurvivingChecks,
    screened: { accepted: [GOOD_CASE, BUG_CASE], rejected: [] },
    sentence: 'Value stays non-negative.',
  });

  assert.equal(exam.selected.listed.length, 1);
  assert.deepEqual(exam.diagnostics, {});
}

void describe('hashCandidateChecks and readCaseDiagnostics', () => {
  void it('extracts inline shell check paths and matches extensionless siblings with word boundaries', async (context) => await checkInlineShellAndBoundaryAwareSiblings(context));
  void it('classifies exit 127/126 and Go/Rust/TS compiler and panic diagnostics', async (context) => await checkExitCodesAndCompilerDiagnostics(context));
  void it('scans only listed checks for diagnostics when surviving checks exist', async (context) => await checkDiagnosticsIgnoresDroppedFalseAlarmChecks(context));
});
