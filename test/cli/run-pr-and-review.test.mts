/** Unit tests for pull-request summary/comment publishing and review CLI modes. */
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  EXIT_FAILED,
  EXIT_VIOLATED,
  NO_SOURCES,
  renderJson,
  renderPullRequest,
  type Report,
} from 'tenet/report';
import {
  assertTextMatch,
  buildClauseReport,
  buildQuestionsReport,
  createDouble,
  executeTestRun,
} from './support/index.mts';

type FolderInput = Readonly<{ folder: string }>;
type VerifyPrFilesInput = Readonly<{ comment: string; report: Report; summary: string }>;

async function verifyPrFiles({ comment, report, summary }: VerifyPrFilesInput): Promise<void> {
  const markdown = renderPullRequest({ report, sources: NO_SOURCES });
  const summaryText = await readFile(summary, 'utf-8');
  const commentText = await readFile(comment, 'utf-8');

  assert.equal(summaryText, `earlier step\n${markdown}`);
  assert.equal(commentText, markdown);
}

async function checkCheckWritesSummaryAndComment({ folder }: FolderInput): Promise<void> {
  const summary = join(folder, 'summary.md');
  const comment = join(folder, 'comment.md');
  const violated = buildClauseReport({ command: 'check', state: 'violated' });
  const reports = new Map<string, Report>([['check', violated]]);
  const double = createDouble({ reports });
  const env = { GITHUB_STEP_SUMMARY: summary, TENET_COMMENT_FILE: comment };

  await writeFile(summary, 'earlier step\n', 'utf-8');

  const ran = await executeTestRun({ args: ['check'], double, env });

  assert.equal(ran.code, EXIT_VIOLATED);
  await verifyPrFiles({ comment, report: violated, summary });
}

async function checkScanSkipsCommentFile({ folder }: FolderInput): Promise<void> {
  const summary = join(folder, 'summary.md');
  const comment = join(folder, 'comment.md');

  await rm(comment);

  const scanDouble = createDouble({});
  const env = { GITHUB_STEP_SUMMARY: summary, TENET_COMMENT_FILE: comment };

  await executeTestRun({ args: ['scan'], double: scanDouble, env });
  await assert.rejects(async () => await readFile(comment, 'utf-8'));
}

async function checkPullRequestSummaryAndComment(): Promise<void> {
  const baseTemp = tmpdir();
  const prefix = join(baseTemp, 'tenet-pr-check-');
  const folder = await mkdtemp(prefix);

  try {
    await checkCheckWritesSummaryAndComment({ folder });
    await checkScanSkipsCommentFile({ folder });
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

async function checkUnwritableSummaryFails(): Promise<void> {
  const baseTemp = tmpdir();
  const prefix = join(baseTemp, 'tenet-pr-missing-');
  const folder = await mkdtemp(prefix);

  try {
    const missing = join(folder, 'no-such-folder', 'summary.md');
    const double = createDouble({});
    const ran = await executeTestRun({ args: ['check'], double, env: { GITHUB_STEP_SUMMARY: missing } });

    assert.equal(ran.code, EXIT_FAILED);
    assertTextMatch({ expected: true, haystack: ran.error, needle: 'summary.md' });
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

async function checkReviewJsonListsWithoutPrompt(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-00000001', 'q-00000002'] });
  const reports = new Map<string, Report>([['questions', listed]]);
  const jsonDouble = createDouble({ reports });
  const jsonRun = await executeTestRun({ args: ['review', '--json'], double: jsonDouble, isAllTerminals: true, keys: 'y' });
  const expectedJson = renderJson({ report: listed });
  const { calls } = jsonDouble.readLog();

  assert.equal(jsonRun.out, expectedJson);
  assert.deepEqual(calls, ['questions']);
}

async function checkReviewWalksOnTerminal(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-00000001', 'q-00000002'] });
  const reports = new Map<string, Report>([['questions', listed]]);
  const walkDouble = createDouble({ reports });
  const walkRun = await executeTestRun({ args: ['review'], double: walkDouble, isAllTerminals: true, keys: 'ys' });
  const { calls } = walkDouble.readLog();

  assert.deepEqual(calls, ['questions', 'answer q-00000001 y']);
  assertTextMatch({ expected: true, haystack: walkRun.error, needle: 'q-00000002' });
  assertTextMatch({ expected: true, haystack: walkRun.out, needle: 'answered q-00000001 with y' });
  assertTextMatch({ expected: false, haystack: walkRun.out, needle: 'y, n, s:' });
}

async function checkReviewNeverPromptsWithoutTerminal(): Promise<void> {
  const listed = buildQuestionsReport({ ids: ['q-00000001'] });
  const reports = new Map<string, Report>([['questions', listed]]);
  const double = createDouble({ reports });
  const listedRun = await executeTestRun({ args: ['review'], double });
  const missingAnswer = await executeTestRun({ args: ['review', 'q-00000001'], double });
  const { calls } = double.readLog();

  assert.deepEqual(calls, ['questions', 'questions']);
  assert.equal(listedRun.error, '');
  assert.equal(missingAnswer.code, EXIT_FAILED);
  assertTextMatch({ expected: true, haystack: missingAnswer.error, needle: 'q-00000001' });
}

void describe('cli pull request publishing and review modes', () => {
  void it('appends GITHUB_STEP_SUMMARY and writes TENET_COMMENT_FILE on tenet check', async () => {
    await checkPullRequestSummaryAndComment();
  });

  void it('fails with exit 3 when GITHUB_STEP_SUMMARY cannot be written', async () => {
    await checkUnwritableSummaryFails();
  });

  void it('lists questions with --json and walks them interactively on a terminal', async () => {
    await checkReviewJsonListsWithoutPrompt();
    await checkReviewWalksOnTerminal();
  });

  void it('never prompts without a terminal and fails when an answer is missing', async () => {
    await checkReviewNeverPromptsWithoutTerminal();
  });
});
