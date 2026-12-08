/** Tests of the survey's bounds: a large folder is split over jobs, and a folder piece covers its subfolders. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Array as Arr, Order } from 'effect';
import { buildSurveySubmit, type PieceSpec, readJobFiles, runSort, type ScriptStep } from './index.mts';

/** The most files one survey job holds, as the report states. */
const MAX_JOB_FILES = 40;

/** The most bytes of source one survey job shows, plus room for its headings. */
const MAX_MESSAGE_BYTES = 72_000;

const HEAVY_FILE_LENGTH = 20_000;

const MANY_FILES = 45;

const HEAVY_FILES = 10;

type PlanInput = { readonly agent: { readonly message: string } };

/** Input of `submitAll`: the input of a scripted model's plan. */
type SubmitAllInput = PlanInput;

/** Submits every file of the job as a function piece. */
function submitAll({ agent }: SubmitAllInput): readonly ScriptStep[] {
  const files = readJobFiles({ message: agent.message });
  const pieces = files.map((path): PieceSpec => [path, 'function', []]);

  return [buildSurveySubmit({ notCode: [], pieces })];
}

type BuildFilesInput = { readonly count: number; readonly folder: string; readonly text: string };

function buildFiles({ count, folder, text }: BuildFilesInput): readonly (readonly [string, string])[] {
  const numbers = [...Array.from({ length: count }).keys()];

  return numbers.map((index) => [`${folder}/file-${String(index).padStart(2, '0')}.txt`, text]);
}

async function checkFileBound(): Promise<void> {
  const files = buildFiles({ count: MANY_FILES, folder: 'big', text: 'x' });
  const { model, sorted } = await runSort({ files, plan: submitAll });
  const rawCounts = model.jobs.map((job) => readJobFiles({ message: job.input.message }).length);
  const descending = Order.flip(Order.Number);
  const counts = Arr.sort(rawCounts, descending);
  const isPart = model.jobs.every((job) => job.input.message.includes('so the folder may not be one piece'));

  assert.deepEqual(counts, [MAX_JOB_FILES, MANY_FILES - MAX_JOB_FILES]);
  assert.ok(isPart);
  assert.equal(sorted.order.length, MANY_FILES);
}

async function checkByteBound(): Promise<void> {
  const text = 'y'.repeat(HEAVY_FILE_LENGTH);
  const files = buildFiles({ count: HEAVY_FILES, folder: 'heavy', text });
  const { model, sorted } = await runSort({ files, plan: submitAll });

  const isBounded = model.jobs.every((job) => job.input.message.length < MAX_MESSAGE_BYTES);
  const isCut = model.jobs.every((job) => job.input.message.includes('call read for the rest'));

  assert.ok(model.jobs.length > 1);
  assert.ok(isBounded);
  assert.ok(isCut);
  assert.equal(sorted.order.length, HEAVY_FILES);
}

/** Input of `planLibPackage`: the input of a scripted model's plan. */
type PlanLibPackageInput = PlanInput;

/** Surveys the folder `lib` as one package piece, and every other job file by file. */
function planLibPackage({ agent }: PlanLibPackageInput): readonly ScriptStep[] {
  if (agent.message.startsWith('Folder: lib\n')) {
    return [buildSurveySubmit({ notCode: [], pieces: [['lib', 'package', []]] })];
  }

  return submitAll({ agent });
}

async function checkFolderPieceSkipsSubfolders(): Promise<void> {
  const files = [['lib/a.txt', 'a'], ['lib/sub/b.txt', 'b'], ['main.txt', 'main']] as const;
  const { model, sorted } = await runSort({ files, plan: planLibPackage });
  const lib = sorted.pieces.find((piece) => piece.path === 'lib');

  assert.equal(model.jobs.length, 2);
  assert.deepEqual(lib?.files, ['lib/a.txt', 'lib/sub/b.txt']);
}

void describe('survey bounds', () => {
  void it('holds at most 40 files in one job', async () => await checkFileBound());
  void it('holds a bounded number of bytes in one job', async () => await checkByteBound());
  void it('skips the subfolders of a folder that became one piece', async () => await checkFolderPieceSkipsSubfolders());
});
