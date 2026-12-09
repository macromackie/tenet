/** The command model: every command, argument, flag, exit code, and example declared once. */
import { EXIT_CANCELLED, EXIT_FAILED, EXIT_HOLDS, EXIT_UNSETTLED, EXIT_VIOLATED } from '../../report/index.mts';
import type { CommandSpec, ExitCodeSpec, FlagSpec } from './types.mts';
import { VERBS } from './verbs.mts';

/** The release version printed by `tenet --version`. */
export const VERSION = '0.56.1';

/** What an agent needs to know, in four sentences. */
export const GUIDE =
  'An agent needs four sentences: read the contracts for the files you touch, ask the keeper when you are unsure, add a clause when you add behavior, and stop only at exit 0.';

/** The exit codes of every command and what each one means. */
export const EXIT_CODES = [
  { code: EXIT_HOLDS, meaning: 'Every clause holds and no question is open.' },
  { code: EXIT_VIOLATED, meaning: 'A clause is violated.' },
  { code: EXIT_UNSETTLED, meaning: 'A clause is unverified or a question is open.' },
  { code: EXIT_FAILED, meaning: 'Tenet itself failed.' },
  { code: EXIT_CANCELLED, meaning: 'The command was interrupted. What was finished is kept.' },
] as const satisfies readonly ExitCodeSpec[];

/** The flags. Every command accepts every one of them. */
export const FLAGS = [
  {
    help: 'Cover the whole repository, not only what changed.',
    kind: 'switch',
    name: 'all',
  },
  {
    help: 'Print the report as one JSON document.',
    kind: 'switch',
    name: 'json',
  },
  {
    help: 'Spend at most this many dollars on models in this command.',
    kind: 'dollars',
    name: 'budget',
  },
  {
    help: 'Stop starting new work after this many seconds and finish what is in flight.',
    kind: 'seconds',
    name: 'time-limit',
  },
  {
    help: 'Keep every Tenet file under the state directory and leave the tree untouched.',
    kind: 'switch',
    name: 'private',
  },
  {
    help: 'Print help.',
    kind: 'help',
    name: 'help',
  },
  {
    help: 'Print the version.',
    kind: 'version',
    name: 'version',
  },
] as const satisfies readonly FlagSpec[];

/** The home screen: `tenet` with no verb. */
export const HOME = {
  arguments: [],
  examples: [
    {
      command: 'tenet',
      why: 'See the map of the project and what needs you.',
    },
    {
      command: 'tenet --json',
      why: 'Read the same map as one JSON document.',
    },
  ],
  name: 'tenet',
  summary: 'Shows the map and what needs you.',
  verb: 'home',
  who: 'Nobody',
} as const satisfies CommandSpec;

/** The home screen followed by the seven verbs, in reference order. */
export const ALL_COMMANDS = [HOME, ...VERBS] as const satisfies readonly CommandSpec[];
