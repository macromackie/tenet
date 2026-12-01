/** A fake keeper sharpen that writes one check passing on the test project as it is. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { readContractPath } from '../../../cases/index.mts';
import type { ProposedCheck } from '../../../protocol/index.mts';
import type { FakeScript, KeeperSharpenInput } from './build-fake-models.mts';
import type { ScriptInput } from './run-scan.mts';

/** A check that passes while the value file starts with `ok`, and its run once written as `repaired.sh`. */
export const PASSING = { body: "grep -q '^ok' src/value.txt\n", name: 'passing.sh' } as const;

/** The run of the check the fake keeper writes. */
export const REPAIRED_RUN = ['/bin/sh', '{assets}/checks/repaired.sh'] as const;

/** Input of `buildRepairedWriter`. */
type BuildRepairedWriterInput = ScriptInput;

/** Input of the returned sharpen. */
type WriteRepairedInput = KeeperSharpenInput;

/** A keeper sharpen that writes a check passing on the code as it is, and proposes it for each clause. */
export function buildRepairedWriter({ project }: BuildRepairedWriterInput): NonNullable<FakeScript['listChecks']> {
  async function writeRepaired({ clauses }: WriteRepairedInput): Promise<readonly ProposedCheck[]> {
    const path = readContractPath({ contract: project.contract, path: 'assets/checks/repaired.sh', root: project.root });

    const folder = dirname(path);

    await mkdir(folder, { recursive: true });
    await writeFile(path, PASSING.body);

    return clauses.map((clause): ProposedCheck => ({ clause, files: ['checks/repaired.sh'], run: REPAIRED_RUN }));
  }

  return writeRepaired;
}
