/** Building canonical `CONTRACT.md` markdown fixture strings for engine tests. */
import { Option } from 'effect';
import { renderSourceLine, type Source } from 'tenet/contracts';

/** One clause definition rendered into a test `CONTRACT.md` document. */
export type ClauseSpec = Readonly<{
  prose?: string;
  sentence: string;
  source?: Source;
}>;

/** Input of `buildContractDoc`. */
export type BuildContractDocInput = Readonly<{
  clauses: readonly ClauseSpec[];
  description?: string;
  governs: string | readonly string[];
  kind?: string;
  name: string;
  pack?: string;
  title?: string;
}>;

type FormatGovernsInput = Readonly<{ governs: string | readonly string[] }>;
type FormatClauseInput = Readonly<{ clause: ClauseSpec }>;
type OptionalHeaderInput = Readonly<{ key: string; value: Option.Option<string> }>;
type WrapBlockInput = Readonly<{ text: Option.Option<string> }>;

function formatGovernsLine({ governs }: FormatGovernsInput): string {
  if (typeof governs === 'string') {
    return `governs: ${JSON.stringify(governs)}`;
  }

  const lines = governs.map((pattern) => `  - ${JSON.stringify(pattern)}`);

  return `governs:\n${lines.join('\n')}`;
}

function formatOptionalHeader({ key, value }: OptionalHeaderInput): readonly string[] {
  if (Option.isNone(value)) {
    return [];
  }

  return [`${key}: ${value.value}`];
}

function wrapOptionalBlock({ text }: WrapBlockInput): string {
  if (Option.isNone(text)) {
    return '';
  }

  return `\n${text.value}\n`;
}

function formatClauseBlock({ clause }: FormatClauseInput): string {
  const source: Source = clause.source ?? { by: 'Alex', on: '2026-04-17', type: 'stated' };
  const renderedSource = renderSourceLine({ source });
  const sourceBlock = wrapOptionalBlock({ text: renderedSource });
  const proseOption = Option.fromUndefinedOr(clause.prose);
  const proseBlock = wrapOptionalBlock({ text: proseOption });

  return `## ${clause.sentence}\n${sourceBlock}${proseBlock}`;
}

/** Renders a valid canonical `CONTRACT.md` document from structured frontmatter and clause specs. */
export function buildContractDoc({
  clauses,
  description = 'Test contract.',
  governs,
  kind,
  name,
  pack,
  title = name,
}: BuildContractDocInput): string {
  const kindOption = Option.fromUndefinedOr(kind);
  const packOption = Option.fromUndefinedOr(pack);
  const kindLines = formatOptionalHeader({ key: 'kind', value: kindOption });
  const packLines = formatOptionalHeader({ key: 'pack', value: packOption });

  const headerLines = [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    formatGovernsLine({ governs }),
    ...kindLines,
    ...packLines,
    '---',
  ];

  const blocks = clauses.map((clause) => formatClauseBlock({ clause }));

  return `${headerLines.join('\n')}\n\n# ${title}\n\n${blocks.join('\n')}`;
}
