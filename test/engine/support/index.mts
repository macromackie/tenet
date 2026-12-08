/** Shared fixtures and helpers for `workspaces/core/worker/test/engine/`. */
export { exitCode } from 'tenet/report';
export { makeProject } from '../../sandbox/index.mts';
export { buildContractDoc, type BuildContractDocInput, type ClauseSpec } from './build-contract-doc.mts';
export { buildTestEnvironment } from './build-environment.mts';
export { buildQuestionsJson } from './build-questions-json.mts';
export { buildContractFiles } from './build-receipt-json.mts';
export {
  createFakeRunner,
  type CreateFakeRunnerInput,
  type FakeRunnerHandler,
  type RecordedJobCall,
} from './create-fake-runner.mts';
export { openTestEngine, type OpenTestEngineInput } from './open-test-engine.mts';
export { createProgressRecorder } from './progress-recorder.mts';
export { readProjectFile } from './read-project-file.mts';
export { runTestCheck } from './run-check.mts';
export { runGitStep } from './run-git.mts';
export { writeFiles } from './write-files.mts';
