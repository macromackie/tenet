/** Starting one host process with merged, capped output and a wall time that kills its whole group. */
export { closeInherited } from './close-inherited.mts';
export type { Running, SandboxCommand } from './process-types.mts';
export { readMessage } from './read-message.mts';
export { type OutputTail, readOutputTail } from './read-output-tail.mts';
export { type ProcessOutcome, runProcess } from './run-process.mts';
