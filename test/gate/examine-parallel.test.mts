/** Tests of the reading exam run at once: overlap, early stop, and the same results as a case-by-case exam. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Effect } from 'effect';
import type { ExamResult, State } from 'tenet/protocol';
import {
  buildReadingScript,
  buildStandardCases,
  buildTimedRead,
  drawStates,
  type ReadingScript,
  readExam,
  runExamScenario,
  type TimedReading,
} from './support/index.mts';

/** How long each reading of the overlap test takes, in milliseconds. */
const READING_MS = 40;

/** The longest random reading, in milliseconds. */
const MAX_RANDOM_MS = 12;

/** How many random scripts the equivalence property is tried on. */
const EQUIVALENCE_TRIALS = 40;

/** The random trials run one after another. */
const TRIALS_AT_ONCE = 1;

const STATES: readonly State[] = ['holds', 'violated', 'unverified'];

const CASE_NAMES = ['as-is', 'ceil-instead-of-floor', 'trunc-for-floor'] as const;

/** What settles the reading exam, by whether every case passed. */
const SETTLED_KINDS = new Map([[false, 'none'], [true, 'reading']] as const);

/** Input of `buildSteadyDelays`. */
type BuildSteadyDelaysInput = { readonly ms: number };

/** The same delay for every reading of every standard case. */
function buildSteadyDelays({ ms }: BuildSteadyDelaysInput): ReadonlyMap<string, readonly number[]> {
  const pairs = CASE_NAMES.map((name) => [name, [ms, ms, ms]] as const);

  return new Map(pairs);
}

/** Input of `readOwn`. */
type ReadOwnInput = { readonly caseName: string; readonly readings: readonly TimedReading[] };

/** The readings of one case. */
function readOwn({ caseName, readings }: ReadOwnInput): readonly TimedReading[] {
  return readings.filter((reading) => reading.caseName === caseName);
}

/** Input of `isOverlapping`. */
type IsOverlappingInput = { readonly readings: readonly TimedReading[] };

/** Whether every reading started before the first one ended. */
function isOverlapping({ readings }: IsOverlappingInput): boolean {
  const ends = readings.map((reading) => reading.endedAt);
  const starts = readings.map((reading) => reading.startedAt);

  return Math.max(...starts) < Math.min(...ends);
}

function isCaseConfirmOverlapping({ caseName, readings }: ReadOwnInput): boolean {
  const repeats = readOwn({ caseName, readings }).slice(1);

  return isOverlapping({ readings: repeats });
}

/** Clause: a-script-or-a-reading-is-examined-three-times-on-every-case-and (confirmation repeats overlap). */
async function checkReadingsOverlap(): Promise<void> {
  const delays = buildSteadyDelays({ ms: READING_MS });
  const answers = buildReadingScript({});
  const { read, readings } = buildTimedRead({ answers, delays });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });
  const counts = CASE_NAMES.map((caseName) => readOwn({ caseName, readings }).length);
  const confirmOverlaps = CASE_NAMES.every((caseName) => isCaseConfirmOverlapping({ caseName, readings }));

  assert.equal(examined.entry.settled_by, 'reading');
  assert.deepEqual(counts, [3, 3, 3]);
  assert.ok(confirmOverlaps, 'confirmation repeats of each case overlap');
}

/** Clause: a-clause-whose-keeper-fails-the-exam-stays-unverified-and-the-receipt (a failed case stops before later cases). */
async function checkFailedCaseStopsLaterCases(): Promise<void> {
  const answers = buildReadingScript({ changes: { 'ceil-instead-of-floor': ['holds', 'holds', 'violated'] } });
  const delays = buildSteadyDelays({ ms: 1 });
  const hangingCases = new Set(['trunc-for-floor']);
  const { read, readings } = buildTimedRead({ answers, delays, hangingCases });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });
  const graded = readExam({ examined }).results.map((result) => result.case);
  const laterStarted = readOwn({ caseName: 'trunc-for-floor', readings }).length;

  assert.deepEqual({ graded, laterStarted, settled: examined.entry.settled_by }, { graded: ['as-is', 'ceil-instead-of-floor'], laterStarted: 0, settled: 'none' });
}

/** A random script of answers, and a random time for each reading. */
type RandomScript = { readonly answers: ReadingScript; readonly delays: ReadonlyMap<string, readonly number[]> };

/** Input of `buildRandomScript`. */
type BuildRandomScriptInput = { readonly seed: number };

/** Draws three answers and three reading times for each standard case. Most answers are the expected ones. */
function buildRandomScript({ seed }: BuildRandomScriptInput): RandomScript {
  const numbers = drawStates({ count: CASE_NAMES.length * 6, seed });
  const steady = buildReadingScript({});

  const drawnCases = [...CASE_NAMES.entries()].map(([index, name]) => {
    const own = numbers.slice(index * 6, (index * 6) + 6);
    const expected = steady.get(name) ?? [];

    const states = [...own.slice(0, 3).entries()].map(([at, value]) => {
      const wrong = STATES.at(value % STATES.length) ?? 'unverified';

      if (value % 4 === 0) {
        return wrong;
      }

      return expected.at(at) ?? wrong;
    });

    return { delays: own.slice(3).map((value) => value % MAX_RANDOM_MS), name, states };
  });

  const answerPairs = drawnCases.map((drawn) => [drawn.name, drawn.states] as const);
  const delayPairs = drawnCases.map((drawn) => [drawn.name, drawn.delays] as const);
  const answers = new Map(answerPairs);
  const delays = new Map(delayPairs);

  return { answers, delays };
}

/** Input of `gradeCaseByCase`. */
type GradeCaseByCaseInput = { readonly answers: ReadingScript };

type ReadCaseGotInput = Readonly<{ expected: State; raw: readonly State[] }>;

/** The effective answers of one case: only round 1 if round 1 misses, else all repeats. */
function readCaseGot({ expected, raw }: ReadCaseGotInput): readonly State[] {
  if (raw.at(0) !== expected) {
    return raw.slice(0, 1);
  }

  return raw;
}

/** The results of the reading exam with per-case round-1 fail-fast, in order up to the first failed case. */
function gradeCaseByCase({ answers }: GradeCaseByCaseInput): readonly ExamResult[] {
  const results: ExamResult[] = [];

  for (const exam of buildStandardCases()) {
    const raw = answers.get(exam.name) ?? [];
    const got = readCaseGot({ expected: exam.expected, raw });

    results.push({ by: 'reading', case: exam.name, expected: exam.expected, got });

    if (got.some((state) => state !== exam.expected)) {
      break;
    }
  }

  return results;
}

/** Clause: a-script-or-a-reading-is-examined-three-times-on-every-case-and (the verdict of a case-by-case exam). */
/** Input of `checkOneTrial`. */
type CheckOneTrialInput = { readonly seed: number };

/** Examines one random script and compares the graded cases, passing answers, and verdict with the case-by-case exam's. */
async function checkOneTrial({ seed }: CheckOneTrialInput): Promise<void> {
  const { answers, delays } = buildRandomScript({ seed });
  const { read } = buildTimedRead({ answers, delays });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });
  const { results } = readExam({ examined });
  const expected = gradeCaseByCase({ answers });
  const passed = expected.every((result) => result.got.every((state) => state === result.expected));
  const settled = SETTLED_KINDS.get(passed);
  const actualCases = results.map((result) => result.case);
  const expectedCases = expected.map((result) => result.case);

  assert.deepEqual({ cases: actualCases, seed, settled: examined.entry.settled_by }, { cases: expectedCases, seed, settled });
}

async function checkSameResultsAsCaseByCase(): Promise<void> {
  const seeds = [...Array.from({ length: EQUIVALENCE_TRIALS }).keys()].map((index) => index + 1);
  // Each trial waits for the one before, so a failure names its seed.
  const trials = Effect.forEach(seeds, (seed) => Effect.promise(async () => await checkOneTrial({ seed })), { concurrency: TRIALS_AT_ONCE });

  await Effect.runPromise(trials);
}

void describe('gate reading exam run at once', () => {
  void it('starts confirmation repeats of each case at the same time', async () => await checkReadingsOverlap());
  void it('ends the exam at a failed case without starting later cases', async () => await checkFailedCaseStopsLaterCases());
  void it('gives the results and the verdict of a case-by-case exam for the same answers', async () => await checkSameResultsAsCaseByCase());
});
