import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';

/** The view folders of one process still in the temporary folder. */
export async function countViewsOf(owner: number): Promise<number> {
  const temp = tmpdir();
  const names = await readdir(temp);
  const marker = `-${String(owner)}-`;

  return names.filter((name) => name.startsWith('tenet-view-') && name.includes(marker)).length;
}
