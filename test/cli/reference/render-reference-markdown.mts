/** Renders the canonical Markdown CLI reference matching `docs/reference/cli.md`. */
import {
  ALL_COMMANDS,
  type CommandSpec,
  EXIT_CODES,
  FLAGS,
  GUIDE,
  renderArgumentUsage,
  renderCommandTitle,
  renderCommandUsage,
  renderFlagUsage,
} from 'tenet/cli';

const MIN_COLUMN_WIDTH = 3;

const GENERATED_COMMENT =
  '<!-- Generated from src/cli/model/model.mts. Rewrite it with TENET_BLESS=1 bun test test/cli/reference.test.mts. -->';

type RenderCommandMarkdownInput = Readonly<{ spec: CommandSpec }>;

type RenderTableInput = Readonly<{
  header: readonly string[];
  rows: readonly (readonly string[])[];
}>;

type FormatRowInput = Readonly<{ cells: readonly string[]; widths: readonly number[] }>;
type FormatCellInput = Readonly<{ cell: string; width: number }>;
type CountTextInput = Readonly<{ text: string }>;

function countTextChars({ text }: CountTextInput): number {
  let count = 0;

  for (const character of text) {
    if (character.length > 0) {
      count += 1;
    }
  }

  return count;
}

function formatCell({ cell, width }: FormatCellInput): string {
  const length = countTextChars({ text: cell });

  if (length >= width) {
    return cell;
  }

  return `${cell}${' '.repeat(width - length)}`;
}

function formatRow({ cells, widths }: FormatRowInput): string {
  const padded = [...cells.entries()].map(([column, cell]) =>
    formatCell({ cell, width: widths[column] ?? MIN_COLUMN_WIDTH }),
  );

  return `| ${padded.join(' | ')} |`;
}

function renderTable({ header, rows }: RenderTableInput): readonly string[] {
  const widths = [...header.entries()].map(([column, title]) => {
    const titleWidth = countTextChars({ text: title });
    const cellWidths = rows.map((row) => countTextChars({ text: row[column] ?? '' }));

    return Math.max(MIN_COLUMN_WIDTH, titleWidth, ...cellWidths);
  });

  const delimiter = widths.map((width) => '-'.repeat(width));

  return [
    formatRow({ cells: header, widths }),
    `| ${delimiter.join(' | ')} |`,
    ...rows.map((row) => formatRow({ cells: row, widths })),
  ];
}

function renderCommandMarkdown({ spec }: RenderCommandMarkdownInput): readonly string[] {
  const lines = [
    '',
    `## \`${renderCommandTitle({ spec })}\``,
    '',
    spec.summary,
    '',
    '```text',
    renderCommandUsage({ spec }),
    '```',
    '',
    `Who works: ${spec.who}.`,
  ];

  if (spec.arguments.length > 0) {
    const rows = spec.arguments.map((argument) => [`\`${renderArgumentUsage({ argument })}\``, argument.help]);
    const tableLines = renderTable({ header: ['Argument', 'What it is'], rows });

    lines.push('', ...tableLines);
  }

  const examples = spec.examples.flatMap((example) => [`# ${example.why}`, example.command]);

  return [...lines, '', '```sh', ...examples, '```'];
}

/** Renders the canonical Markdown reference matching `docs/reference/cli.md`. */
export function renderReferenceMarkdown(): string {
  const commandRows = ALL_COMMANDS.map((spec) => [`\`${renderCommandUsage({ spec })}\``, spec.summary, spec.who]);
  const flagRows = FLAGS.map((flag) => [`\`${renderFlagUsage({ flag })}\``, flag.help]);
  const exitRows = EXIT_CODES.map((exit) => [String(exit.code), exit.meaning]);

  const lines = [
    '# Tenet command line',
    '',
    GENERATED_COMMENT,
    '',
    GUIDE,
    '',
    ...renderTable({ header: ['Command', 'What it does', 'Who works'], rows: commandRows }),
    '',
    '## Flags',
    '',
    'Every command accepts every flag.',
    '',
    ...renderTable({ header: ['Flag', 'What it does'], rows: flagRows }),
    '',
    '## Exit codes',
    '',
    ...renderTable({ header: ['Code', 'Meaning'], rows: exitRows }),
    ...ALL_COMMANDS.flatMap((spec) => renderCommandMarkdown({ spec })),
  ];

  return `${lines.join('\n')}\n`;
}
