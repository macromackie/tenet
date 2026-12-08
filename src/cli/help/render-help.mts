/** Renders `--help` output directly from the command model. */
import {
  ALL_COMMANDS,
  type CommandSpec,
  EXIT_CODES,
  FLAGS,
  GUIDE,
  renderArgumentUsage,
  renderCommandUsage,
  renderFlagUsage,
  VERBS,
} from '../model/index.mts';

const EXIT_CODE_WIDTH = 5;
const COLUMN_GAP = 2;
const USAGE_PREFIX = 'Usage: ';
const USAGE_INDENT = '       ';

/** Input of `renderHelp`. */
type RenderHelpInput = Readonly<{ spec: CommandSpec }>;

type RenderRowsInput = Readonly<{
  heading: string;
  rows: readonly (readonly [string, string])[];
}>;

type RenderDetailsInput = Readonly<{ spec: CommandSpec }>;

function renderRows({ heading, rows }: RenderRowsInput): readonly string[] {
  const widths = rows.map(([label]) => label.length);
  const widest = Math.max(0, ...widths);
  const padded = rows.map(([label, help]) => `  ${label.padEnd(widest + COLUMN_GAP)}${help}`);

  return [heading, ...padded];
}

function renderUsageBlock({ spec }: RenderHelpInput): string {
  if (spec.verb === 'home') {
    const lines = ALL_COMMANDS.map((command) => renderCommandUsage({ spec: command }));

    return `${USAGE_PREFIX}${lines.join(`\n${USAGE_INDENT}`)}`;
  }

  return `${USAGE_PREFIX}${renderCommandUsage({ spec })}`;
}

function renderDetails({ spec }: RenderDetailsInput): string {
  const examples = spec.examples.flatMap((example) => [`  ${example.command}`, `      ${example.why}`]);

  return [`Who works: ${spec.who}`, '', 'Examples:', ...examples].join('\n');
}

function renderExitCodes(): string {
  const rows = EXIT_CODES.map((exit) => `  ${String(exit.code).padEnd(EXIT_CODE_WIDTH)}${exit.meaning}`);

  return ['Exit codes:', ...rows].join('\n');
}

function renderLeadSection({ spec }: RenderHelpInput): readonly string[] {
  if (spec.verb === 'home') {
    const commandRows = VERBS.map((verb) => [verb.name, verb.summary] as const);

    return [renderRows({ heading: 'Commands:', rows: commandRows }).join('\n')];
  }

  if (spec.arguments.length > 0) {
    const argumentRows = spec.arguments.map((argument) => [renderArgumentUsage({ argument }), argument.help] as const);

    return [renderRows({ heading: 'Arguments:', rows: argumentRows }).join('\n')];
  }

  return [];
}

function renderBodySections({ spec }: RenderHelpInput): readonly string[] {
  const flagRows = FLAGS.map((flag) => [renderFlagUsage({ flag }), flag.help] as const);
  const flagBlock = renderRows({ heading: 'Options:', rows: flagRows }).join('\n');

  return [...renderLeadSection({ spec }), flagBlock];
}

/** Renders the `--help` output for the home screen or one verb from the command model. */
export function renderHelp({ spec }: RenderHelpInput): string {
  const usage = renderUsageBlock({ spec });
  const details = renderDetails({ spec });
  const blocks = [spec.summary, usage, ...renderBodySections({ spec })];

  if (spec.verb === 'home') {
    const exits = renderExitCodes();

    blocks.push(GUIDE, details, exits);
  } else {
    blocks.push(details);
  }

  return `${blocks.join('\n\n')}\n`;
}
