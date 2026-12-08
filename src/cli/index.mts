/** Tenet CLI: single command model, parser, reference generator, interactive review, live progress, and runner. */
export { executeVerb } from './dispatch.mts';
export {
  buildTerminal,
  emitReport,
  publishPullRequest,
  writeUsageError,
} from './emit/index.mts';
export {
  buildEngineEnvironment,
  type Environment,
  type GitHubEnvironment,
  type ModelOverrides,
  readEnvironment,
  type ScreenEnvironment,
} from './environment/index.mts';
export {
  buildFailure,
  buildFailureReport,
  renderPanicMessage,
} from './failure/index.mts';
export { renderHelp, renderVersion } from './help/index.mts';
export { createLiveLine } from './live.mts';
export {
  ALL_COMMANDS,
  type ArgumentSpec,
  type CommandSpec,
  type ExampleSpec,
  EXIT_CODES,
  type ExitCodeSpec,
  type FlagKind,
  FLAGS,
  type FlagSpec,
  GUIDE,
  HOME,
  renderArgumentUsage,
  renderCommandTitle,
  renderCommandUsage,
  renderFlagUsage,
  type Verb,
  VERBS,
  VERSION,
} from './model/index.mts';
export type {
  EngineEnvironment,
  EngineOperations,
  OpenEngineInput,
  OpenOperations,
  ProgressSink,
  ProgressUpdate,
} from './operations.mts';
export {
  type CliStreams,
  INTERRUPT_KEY,
  type KeyReader,
  openProcessStreams,
  type ProcessStreams,
  type Terminals,
  type TextWriter,
} from './output.mts';
export {
  type Flags,
  type Invocation,
  parseArguments,
  type Parsed,
  readInvocationValue,
  readInvocationValues,
} from './parser/index.mts';
export { walkReview } from './review.mts';
export { runCli, type RunCliInput } from './run.mts';
export { formatDate, readGitName } from './today/index.mts';
