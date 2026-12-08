/** Single declaration of Tenet's command model: home screen, seven verbs, flags, and exit codes. */
export { ALL_COMMANDS, EXIT_CODES, FLAGS, GUIDE, HOME, VERSION } from './model.mts';
export { renderArgumentUsage } from './render-argument-usage.mts';
export { renderCommandTitle } from './render-command-title.mts';
export { renderCommandUsage } from './render-command-usage.mts';
export { renderFlagUsage } from './render-flag-usage.mts';
export type { ArgumentSpec, CommandSpec, ExampleSpec, ExitCodeSpec, FlagKind, FlagSpec, Verb } from './types.mts';
export { VERBS } from './verbs.mts';
