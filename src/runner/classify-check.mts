import type { CheckRun, Isolated } from '../protocol/index.mts';

/** Input of check classification. */
type ClassifyCheckInput = Readonly<{ isolated: Isolated }>;

/** A check that exited 0 holds, one that exited 1 is violated, and every other ending is an error. */
export function classifyCheck({ isolated }: ClassifyCheckInput): CheckRun['result'] {
  if (isolated.ended !== 'exit') {
    return 'error';
  }

  if (isolated.exit === 0) {
    return 'holds';
  }

  if (isolated.exit === 1) {
    return 'violated';
  }

  return 'error';
}
