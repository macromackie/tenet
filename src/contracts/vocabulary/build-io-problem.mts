/** Creating a located problem from an IO error. */
import { type ContractProblem, createProblem } from './problem.mts';

/** Input of `buildIoProblem`. */
type BuildIoProblemInput = Readonly<{ error: unknown; path: string }>;

type DescribeErrorInput = Readonly<{ error: unknown }>;

function describeError({ error }: DescribeErrorInput): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  const encoded = JSON.stringify(error);

  if (typeof encoded === 'string') {
    return encoded;
  }

  return 'unknown error';
}

/** Creates a problem reading or writing `path`. */
export function buildIoProblem({ error, path }: BuildIoProblemInput): ContractProblem {
  const detail = describeError({ error });

  return createProblem({ message: `cannot access the file: ${detail}`, path });
}
