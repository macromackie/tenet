import { runTool } from '../sandbox/index.mts';

const DECIMAL = 10;

/**
 * The processes whose command line names `sleep <seconds>`, as numbers. The length of the sleep names one run of one
 * test, so another test or another run of the suite never matches.
 */
export async function listMarked(seconds: string): Promise<readonly number[]> {
  const found = await runTool({ commandArguments: ['-f', `sleep ${seconds}( |$)`], file: 'pgrep' });
  const lines = found.stdout.split('\n').filter((line) => line.length > 0);

  return lines.map((line) => Number.parseInt(line, DECIMAL));
}
