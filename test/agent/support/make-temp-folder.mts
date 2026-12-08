/** A fresh temporary folder for one test. */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Creates an empty folder under the system's temporary folder. */
export async function makeTempFolder(): Promise<string> {
  const system = tmpdir();
  const base = join(system, 'tenet-agent-');

  return await mkdtemp(base);
}
