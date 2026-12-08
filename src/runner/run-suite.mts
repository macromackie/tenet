import type { Edit, Isolated, RunIsolated } from '../protocol/index.mts';

/** The default wall time of the fixed suite, in milliseconds. */
const SUITE_WALL_MS = 900_000;

/**
 * Input of a suite run. `suite` is the shell command from the settings. `edits` are relative to `scope`, which
 * defaults to the project root.
 */
type RunSuiteInput = Readonly<{
  edits?: readonly Edit[];
  root: string;
  runIsolated: RunIsolated;
  scope?: string;
  suite: string;
  wallMs?: number;
}>;

/** How the suite ended. It passed only when it exited 0. `output` is the tail of its output. */
type SuiteResult = Isolated & Readonly<{ hasPassed: boolean }>;

/** Run the fixed suite command with `/bin/sh -c` in the sandbox, from the project root. */
export async function runSuite({
  edits = [],
  root,
  runIsolated,
  scope = '',
  suite,
  wallMs = SUITE_WALL_MS,
}: RunSuiteInput): Promise<SuiteResult> {
  const argv = ['/bin/sh', '-c', suite];
  const limits = { wallMs };
  const isolated = await runIsolated({ argv, cwd: '', edits, limits, root, scope });
  const passed = isolated.ended === 'exit' && isolated.exit === 0;

  return { ...isolated, hasPassed: passed };
}
