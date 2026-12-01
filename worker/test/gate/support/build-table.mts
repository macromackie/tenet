/** Builds a result table for the fake runner from plain rows. */

import type { CheckRun } from '../../../protocol/index.mts';
import type { ResultTable } from './build-fake-run-checks.mts';

/** One row per check: its name, then its result on each case by case name. */
export type BuildTableInput = { readonly rows: readonly (readonly [string, Readonly<Record<string, CheckRun['result']>>])[] };

/** Turns rows into the nested map the fake runner reads. */
export function buildTable({ rows }: BuildTableInput): ResultTable {
  const entries = rows.map(([name, results]) => {
    const byCase = Object.entries(results);

    return [name, new Map(byCase)] as const;
  });

  return new Map(entries);
}
