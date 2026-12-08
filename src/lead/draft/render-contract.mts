/** Renders a contract in the canonical form of the contract format, for the keeper's brief. */

import { Option } from 'effect';
import type { DraftClause, Kind } from '../../protocol/index.mts';
import { renderClause } from './render-clause.mts';

/** Input of `renderContract`. */
type RenderContractInput = {
  readonly clauses: readonly DraftClause[];
  readonly description: string;
  readonly governs: readonly string[];
  readonly kind: Option.Option<Kind>;
  readonly name: string;
  readonly title: string;
};

/** The document, and the 1-based line of each clause's heading in clause order. */
type Rendered = { readonly document: string; readonly lines: readonly number[] };

type RenderScalarInput = { readonly text: string };

/** A YAML scalar that could be read as something other than plain text is quoted. */
const NEEDS_QUOTES = /^[\s\-?:,\[\]\{\}#*!\|>'"%@`]|^&|: | #|\s$/v;

function renderScalar({ text }: RenderScalarInput): string {
  if (NEEDS_QUOTES.test(text) || text === '') {
    return JSON.stringify(text);
  }

  return text;
}

type ReadStartsInput = { readonly bodies: readonly (readonly string[])[]; readonly first: number };

/** The 1-based line of each clause heading, given the line the first one starts on. */
function readStarts({ bodies, first }: ReadStartsInput): readonly number[] {
  const starts: number[] = [];
  let next = first;

  for (const body of bodies) {
    starts.push(next);

    next += body.length;
  }

  return starts;
}

type RenderGovernsInput = Pick<RenderContractInput, 'governs'>;

function renderGoverns({ governs }: RenderGovernsInput): readonly string[] {
  const scalars = governs.map((glob) => renderScalar({ text: glob }));

  if (scalars.length === 1) {
    return [`governs: ${scalars.join('')}`];
  }

  return ['governs:', ...scalars.map((glob) => `  - ${glob}`)];
}

/** Renders the frontmatter, the title and every clause, with one blank line around headings. */
export function renderContract(input: RenderContractInput): Rendered {
  const kinds = Option.toArray(input.kind).map((kind) => `kind: ${kind}`);
  const governs = renderGoverns(input);
  const name = `name: ${renderScalar({ text: input.name })}`;
  const description = `description: ${renderScalar({ text: input.description })}`;
  const head = ['---', name, description, ...governs, ...kinds, '---', '', `# ${input.title}`, ''];
  const bodies = input.clauses.map((clause) => renderClause({ clause }));
  const starts = readStarts({ bodies, first: head.length + 1 });
  const text = [...head, ...bodies.flat()].join('\n');

  return { document: `${text.trimEnd()}\n`, lines: starts };
}
