/** Draws a random result table for the standard cases from a seed. */

import type { CheckRun } from '../../../../protocol/index.mts';
import type { BuildTableInput } from '../build-table.mts';
import { MAX_RANDOM_CHECKS } from '../constants.mts';
import { drawStates } from './draw-states.mts';

/** Input of `buildRandomRows`. The same seed always gives the same rows. */
export type BuildRandomRowsInput = { readonly seed: number };

type Row = BuildTableInput['rows'][number];

const RESULTS: readonly CheckRun['result'][] = ['holds', 'violated', 'error'];

const CASES_PER_CHECK = 3;

type ReadResultInput = { readonly state: number };

function readResult({ state }: ReadResultInput): CheckRun['result'] {
  return RESULTS.at(state % RESULTS.length) ?? 'error';
}

type BuildRowInput = { readonly index: number; readonly states: readonly number[] };

function buildRow({ index, states }: BuildRowInput): Row {
  const start = 1 + (index * CASES_PER_CHECK);
  const drawn = states.slice(start, start + CASES_PER_CHECK);
  const [asIs = 'error', ceil = 'error', trunc = 'error'] = drawn.map((state) => readResult({ state }));
  const results = { 'as-is': asIs, 'ceil-instead-of-floor': ceil, 'trunc-for-floor': trunc };

  return [`check-${String(index)}`, results];
}

/** Draws zero to three checks, each with a random result on each standard case. */
export function buildRandomRows({ seed }: BuildRandomRowsInput): BuildTableInput['rows'] {
  const states = drawStates({ count: 1 + (MAX_RANDOM_CHECKS * CASES_PER_CHECK), seed });
  const first = states.at(0) ?? 0;
  const count = first % (MAX_RANDOM_CHECKS + 1);
  const indexes = [...states.slice(0, count).keys()];

  return indexes.map((index) => buildRow({ index, states }));
}
