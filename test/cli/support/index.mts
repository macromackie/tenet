/** Shared test doubles and report builders for CLI unit tests. */
export { assertOptionValue } from './assert-option-value.mts';
export { assertTextMatch } from './assert-text-match.mts';
export { buildBaseReport } from './build-base-report.mts';
export { buildClauseReport } from './build-clause-report.mts';
export { buildFailedReport } from './build-failed-report.mts';
export { buildQuestionsReport } from './build-questions-report.mts';
export {
  createCaptureStreams,
  type CreateCaptureStreamsInput,
} from './create-capture-streams.mts';
export {
  createDouble,
  type DoubleHandle,
  type DoubleLog,
} from './create-double.mts';
export { createTypedKeys } from './create-typed-keys.mts';
export { executeTestRun } from './execute-test-run.mts';
