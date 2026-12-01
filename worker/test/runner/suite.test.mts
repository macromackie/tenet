import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { runSuite } from '../../runner/index.mts';
import { makeProject, runIsolated } from '../sandbox/index.mts';

async function checkFixedSuitePassesOrFails(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'test.sh': 'echo running; test -e ok\n' } });
  const failed = await runSuite({ root, runIsolated, suite: 'sh test.sh' });
  const passed = await runSuite({ edits: [{ find: 'test -e ok', path: 'test.sh', replace: 'true' }], root, runIsolated, suite: 'sh test.sh' });
  const slow = await runSuite({ root, runIsolated, suite: 'sleep 30', wallMs: 300 });

  assert.equal(failed.hasPassed, false);
  assert.equal(failed.output, 'running\n');
  assert.equal(passed.hasPassed, true);
  assert.equal(slow.ended, 'timeout');
  assert.equal(slow.hasPassed, false);
}

void describe('suite', () => {
  // Clause: A command that exceeds a time, memory or process limit ends as an error.
  void it('the fixed suite passes or fails with the tail of its output', async (context) => await checkFixedSuitePassesOrFails(context));
});
