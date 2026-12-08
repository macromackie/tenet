import { runTool } from '../sandbox/index.mts';

/** The bytes in a folder and everything in it, as `du` counts their apparent sizes. */
export async function measureBytes(folder: string): Promise<number> {
  const counted = await runTool({ commandArguments: ['-sb', folder], file: 'du' });
  const [count = '0'] = counted.stdout.split('\t');

  return Number(count);
}
