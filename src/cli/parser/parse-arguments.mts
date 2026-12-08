/** Parses command-line arguments strictly from Tenet's single command model. */
import { Option } from 'effect';
import { renderHelp, renderVersion } from '../help/index.mts';
import { type CommandSpec, HOME, VERBS } from '../model/index.mts';
import { parseNumericFlag } from './parse-numeric-flag.mts';
import type { Flags, Parsed } from './types.mts';

const BUDGET_PREFIX = '--budget=';
const BUDGET_HELP = 'expected an amount of dollars, such as 5 or 0.50';
const TIME_LIMIT_PREFIX = '--time-limit=';
const TIME_LIMIT_HELP = 'expected a positive number of seconds, such as 600 or 900';
const VERB_ENTRIES: readonly (readonly [string, CommandSpec])[] = VERBS.map((verb) => [verb.name, verb]);
const VERB_SPECS: ReadonlyMap<string, CommandSpec> = new Map(VERB_ENTRIES);

/** Input of `parseArguments`. */
type ParseArgumentsInput = Readonly<{ args: readonly string[] }>;

type ScanState = Readonly<{
  budgetUsd: Option.Option<number>;
  hasVerb: boolean;
  includeAll: boolean;
  isAfterSeparator: boolean;
  isPrivate: boolean;
  positionals: readonly string[];
  spec: CommandSpec;
  timeLimitSeconds: Option.Option<number>;
  useJson: boolean;
}>;

type MakeUsageInput = Readonly<{ message: string; useJson: boolean }>;
type HandleSwitchFlagInput = Readonly<{ state: ScanState; token: string; useJsonFlag: boolean }>;

type HandleTokenInput = Readonly<{
  args: readonly string[];
  index: number;
  state: ScanState;
  token: string;
  useJsonFlag: boolean;
}>;

type TokenStep =
  | Readonly<{ done: Parsed; kind: 'done' }>
  | Readonly<{ kind: 'next'; nextState: ScanState; step: number }>;

type BindPositionalsInput = Readonly<{ state: ScanState; useJsonFlag: boolean }>;

type TakeArgumentValuesInput = Readonly<{
  argument: CommandSpec['arguments'][number];
  cursor: number;
  positionals: readonly string[];
}>;

type TakenArgumentValues = Readonly<{
  nextCursor: number;
  values: readonly string[];
}>;

type FinishBindingInput = Readonly<{
  cursor: number;
  state: ScanState;
  useJsonFlag: boolean;
  values: ReadonlyMap<string, readonly string[]>;
}>;

function makeUsage({ message, useJson }: MakeUsageInput): Parsed {
  return { kind: 'usage', message: `${message}\n`, useJson };
}

type NumericOptionSpec = Readonly<{
  field: 'budgetUsd' | 'timeLimitSeconds';
  help: string;
  label: string;
  min: number;
  prefix: string;
}>;

type HandleNumericOptionInput = HandleTokenInput & Readonly<{ option: NumericOptionSpec }>;

const BUDGET_OPTION = {
  field: 'budgetUsd',
  help: BUDGET_HELP,
  label: '--budget <dollars>',
  min: 0,
  prefix: BUDGET_PREFIX,
} as const satisfies NumericOptionSpec;

const TIME_LIMIT_OPTION = {
  field: 'timeLimitSeconds',
  help: TIME_LIMIT_HELP,
  label: '--time-limit <seconds>',
  min: 1,
  prefix: TIME_LIMIT_PREFIX,
} as const satisfies NumericOptionSpec;

function handleNumericOption({ args, index, option, state, token, useJsonFlag }: HandleNumericOptionInput): TokenStep {
  const outcome = parseNumericFlag({ args, help: option.help, index, label: option.label, min: option.min, prefix: option.prefix, token });

  if (outcome.kind === 'error') {
    return { done: makeUsage({ message: outcome.message, useJson: useJsonFlag }), kind: 'done' };
  }

  return { kind: 'next', nextState: { ...state, [option.field]: Option.some(outcome.value) }, step: outcome.step };
}

function handleSwitchFlag({ state, token, useJsonFlag }: HandleSwitchFlagInput): TokenStep {
  if (token === '--all') {
    return { kind: 'next', nextState: { ...state, includeAll: true }, step: 1 };
  }

  if (token === '--json') {
    return { kind: 'next', nextState: { ...state, useJson: true }, step: 1 };
  }

  if (token === '--private') {
    return { kind: 'next', nextState: { ...state, isPrivate: true }, step: 1 };
  }

  return { done: makeUsage({ message: `error: unexpected argument '${token}' found`, useJson: useJsonFlag }), kind: 'done' };
}

function handleFlag({ args, index, state, token, useJsonFlag }: HandleTokenInput): TokenStep {
  if (token === '--help') {
    return { done: { kind: 'help', text: renderHelp({ spec: state.spec }) }, kind: 'done' };
  }

  if (token === '--version') {
    return { done: { kind: 'help', text: renderVersion() }, kind: 'done' };
  }

  if (token === '--budget' || token.startsWith(BUDGET_PREFIX)) {
    return handleNumericOption({ args, index, option: BUDGET_OPTION, state, token, useJsonFlag });
  }

  if (token === '--time-limit' || token.startsWith(TIME_LIMIT_PREFIX)) {
    return handleNumericOption({ args, index, option: TIME_LIMIT_OPTION, state, token, useJsonFlag });
  }

  return handleSwitchFlag({ state, token, useJsonFlag });
}

function handleVerbOrPositional({ state, token, useJsonFlag }: HandleSwitchFlagInput): TokenStep {
  if (!state.hasVerb && !state.isAfterSeparator) {
    const found = VERB_SPECS.get(token);

    if (found === undefined) {
      return { done: makeUsage({ message: `error: unrecognized subcommand '${token}'`, useJson: useJsonFlag }), kind: 'done' };
    }

    return { kind: 'next', nextState: { ...state, hasVerb: true, spec: found }, step: 1 };
  }

  return { kind: 'next', nextState: { ...state, positionals: [...state.positionals, token] }, step: 1 };
}

function handleToken({ args, index, state, token, useJsonFlag }: HandleTokenInput): TokenStep {
  if (!state.isAfterSeparator && token === '--') {
    return { kind: 'next', nextState: { ...state, isAfterSeparator: true }, step: 1 };
  }

  if (!state.isAfterSeparator && token.startsWith('-')) {
    return handleFlag({ args, index, state, token, useJsonFlag });
  }

  return handleVerbOrPositional({ state, token, useJsonFlag });
}

function takeArgumentValues({ argument, cursor, positionals }: TakeArgumentValuesInput): TakenArgumentValues {
  if (argument.allowsMany) {
    return { nextCursor: positionals.length, values: positionals.slice(cursor) };
  }

  const single = positionals[cursor];

  if (single === undefined) {
    return { nextCursor: cursor, values: [] };
  }

  return { nextCursor: cursor + 1, values: [single] };
}

function finishBinding({ cursor, state, useJsonFlag, values }: FinishBindingInput): Parsed {
  const extra = state.positionals[cursor];

  if (extra !== undefined) {
    return makeUsage({ message: `error: unexpected argument '${extra}' found`, useJson: useJsonFlag });
  }

  const flags: Flags = {
    budgetUsd: state.budgetUsd,
    includeAll: state.includeAll,
    isPrivate: state.isPrivate,
    timeLimitSeconds: state.timeLimitSeconds,
    useJson: state.useJson,
  };

  return { invocation: { flags, values, verb: state.spec.verb }, kind: 'run' };
}

function bindPositionals({ state, useJsonFlag }: BindPositionalsInput): Parsed {
  const values = new Map<string, readonly string[]>();
  let cursor = 0;

  for (const argument of state.spec.arguments) {
    const taken = takeArgumentValues({ argument, cursor, positionals: state.positionals });

    if (argument.isRequired && taken.values.length === 0) {
      const message = `error: the following required arguments were not provided:\n  <${argument.name}>`;

      return makeUsage({ message, useJson: useJsonFlag });
    }

    values.set(argument.name, taken.values);

    cursor = taken.nextCursor;
  }

  return finishBinding({ cursor, state, useJsonFlag, values });
}

function createInitialState(): ScanState {
  return {
    budgetUsd: Option.none(),
    hasVerb: false,
    includeAll: false,
    isAfterSeparator: false,
    isPrivate: false,
    positionals: [],
    spec: HOME,
    timeLimitSeconds: Option.none(),
    useJson: false,
  };
}

/** Parses `args` (without the program name) against the command model. */
export function parseArguments({ args }: ParseArgumentsInput): Parsed {
  const useJsonFlag = args.includes('--json');
  let state = createInitialState();

  for (let index = 0; index < args.length;) {
    const outcome = handleToken({ args, index, state, token: args[index] ?? '', useJsonFlag });

    if (outcome.kind === 'done') {
      return outcome.done;
    }

    state = outcome.nextState;
    index += outcome.step;
  }

  return bindPositionals({ state, useJsonFlag });
}
