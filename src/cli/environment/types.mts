/** Environment configuration types read once at CLI startup. */
import type { Option } from 'effect';

/** The `GITHUB_*` and comment-file variables of a pull request run. */
export type GitHubEnvironment = Readonly<{
  baseRef: Option.Option<string>;
  commentFile: Option.Option<string>;
  eventName: Option.Option<string>;
  eventPath: Option.Option<string>;
  isActionsRun: boolean;
  stepSummary: Option.Option<string>;
}>;

/** Terminal drawing capabilities read from environment variables. */
export type ScreenEnvironment = Readonly<{
  hasNoColor: boolean;
  isDumbTerminal: boolean;
  isUtf8: boolean;
}>;

/** Model overrides read from `TENET_*_MODEL` environment variables. */
export type ModelOverrides = Readonly<{
  examiner: Option.Option<string>;
  keeper: Option.Option<string>;
  lead: Option.Option<string>;
}>;

/** All environment settings consumed by the CLI. Empty strings count as unset. */
export type Environment = Readonly<{
  github: GitHubEnvironment;
  hasModelKey: boolean;
  isCi: boolean;
  models: ModelOverrides;
  replay: Option.Option<string>;
  sandbox: Option.Option<string>;
  sandboxImage: Option.Option<string>;
  screen: ScreenEnvironment;
  stateDirectory: Option.Option<string>;
}>;
