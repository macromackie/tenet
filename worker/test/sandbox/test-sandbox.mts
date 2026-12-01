/** The sandbox and the check runner of a test run whose state directory is the default one of each project. */
import { DEFAULT_STATE_DIRECTORY } from '../../cases/index.mts';
import { createRunChecks } from '../../runner/index.mts';
import { createRunIsolated } from '../../sandbox/index.mts';

/** Runs one command in the sandbox, with `.tenet/` of the project as the state directory. */
export const runIsolated = createRunIsolated({ stateDirectory: DEFAULT_STATE_DIRECTORY });

/** Runs the listed checks of clauses in `runIsolated`. */
export const runChecks = createRunChecks({ runIsolated });
