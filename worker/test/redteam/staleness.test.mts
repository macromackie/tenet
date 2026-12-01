/**
 * Red team: a check changed after its exam must make its receipt entry stale. This test failed while the hash read
 * CRLF as LF, which a shell does not, and now guards that hashes read bytes as they are.
 */

import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import { hashFile } from '../../cases/index.mts';
import { isCurrent } from '../../gate/index.mts';
import type { Isolated } from '../../protocol/index.mts';
import { runIsolated } from '../sandbox/index.mts';
import { makeNestedProject } from './support/index.mts';

/**
 * Fails when the data holds the word `bad`. In the CRLF copy, grep is asked for `data.txt\r`, which does not exist, so
 * the copy always holds. The last line has no line ending, so it runs the same in both.
 */
const CHECK_LF = 'grep -q bad data.txt\n[ $? -ne 0 ]';
const CHECK_CRLF = CHECK_LF.replaceAll('\n', '\r\n');

type RunBothInput = Readonly<{ root: string }>;

/** Run the LF and the CRLF copy of the check on data that breaks the clause, and return their exit codes. */
async function runBoth({ root }: RunBothInput): Promise<readonly Isolated['exit'][]> {
  const scripts = ['checks/lf.sh', 'checks/crlf.sh'];
  const runs = Effect.forEach(scripts, (script) => Effect.promise(async () => await runIsolated({ argv: ['/bin/sh', script], cwd: '', root })), { concurrency: 1 });
  const done = await Effect.runPromise(runs);

  return done.map((run) => run.exit);
}

/** Input of `isEntryCurrent`: the project root, as for `runBoth`. */
type IsEntryCurrentInput = RunBothInput;

/** Hash the LF copy as the exam recorded it, then ask whether the entry is current with the CRLF copy on disk. */
async function isEntryCurrent({ root }: IsEntryCurrentInput): Promise<boolean> {
  const lfPath = join(root, 'checks/lf.sh');
  const crlfPath = join(root, 'checks/crlf.sh');
  const recorded = await hashFile({ path: lfPath });
  const onDisk = await hashFile({ path: crlfPath });
  const check = { files: { 'checks/cap.sh': recorded }, run: ['/bin/sh', '{assets}/checks/cap.sh'] };
  const entry = { checks: [check], exam: { cases: 'c', examiner: 'e', keeper: 'k', passed: true, results: [] }, sentence: 's', settled_by: 'script' } as const;
  const cases = Option.some('c');
  const hashes = new Map([['checks/cap.sh', onDisk]]);

  return isCurrent({ cases, entry, files: hashes, sentence: 's' });
}

async function checkCheckWhoseLineEndingsChange(context: TestContext): Promise<void> {
  const files = { 'checks/crlf.sh': CHECK_CRLF, 'checks/lf.sh': CHECK_LF, 'data.txt': 'bad\n' };
  const { root } = await makeNestedProject({ context, files, outside: {} });
  const exits = await runBoth({ root });
  const current = await isEntryCurrent({ root });

  assert.deepEqual(exits, [1, 0], 'the two scripts should decide differently');
  assert.equal(current, false, 'the edited check, which now always holds, still reads as current');
}

void describe('staleness', () => {
  // Clause (contract-format): Hashes are BLAKE3 over file bytes as they are, written as `blake3:<hex>`.
  // Clause (contract-format): A receipt entry is current when `sentence`, every hash in `files` and `cases` match the files on disk.
  // Clause (clause-state): A clause whose receipt entry is missing or not current is `unverified`.
  void it('a check whose line endings change what it does is no longer current', async (context) => await checkCheckWhoseLineEndingsChange(context));
});
