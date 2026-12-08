/** Rendering a new contract into canonical `CONTRACT.md` form. */
import { Option } from 'effect';
import { renderClause, renderGoverns, renderYamlScalar } from './format/index.mts';
import type { CreateContract } from './types.mts';

/** Input of `renderContractDocument`. */
type RenderContractDocumentInput = Readonly<{ create: CreateContract }>;

type FormatIntroInput = Readonly<{ intro: Option.Option<string> }>;

function formatIntro({ intro }: FormatIntroInput): string {
  if (Option.isNone(intro)) {
    return '';
  }

  const trimmed = intro.value.trim();

  if (trimmed.length === 0) {
    return '';
  }

  return `\n${trimmed}\n`;
}

/** Renders a new contract in canonical form with one blank line around headings. */
export function renderContractDocument({ create }: RenderContractDocumentInput): string {
  const kindOption = Option.fromUndefinedOr(create.kind);
  const formattedKind = Option.map(kindOption, (kind) => `kind: ${kind}\n`);
  const kindLine = Option.getOrElse(formattedKind, () => '');

  const introOption = Option.fromUndefinedOr(create.intro);
  const introBlock = formatIntro({ intro: introOption });
  const description = renderYamlScalar({ value: create.description });
  const noIndent = Option.none<string>();
  const governs = renderGoverns({ globs: create.governs, indent: noIndent, newline: '\n' });

  const clauses = create.clauses.map((clause) => {
    const rendered = renderClause({ clause, newline: '\n' });

    return `\n${rendered}`;
  });

  return `---\nname: ${create.name}\ndescription: ${description}\n${governs}${kindLine}---\n\n# ${create.title}\n${introBlock}${clauses.join('')}`;
}
