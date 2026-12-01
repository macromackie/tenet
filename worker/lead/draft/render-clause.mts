/** Renders one clause section in the canonical form of the contract format. */

import { Option } from 'effect';
import type { DraftClause, Source } from '../../protocol/index.mts';

/** Input of `renderClause`. */
type RenderClauseInput = { readonly clause: DraftClause };

type RenderSourceInput = { readonly source: Source };

type RenderStatedInput = { readonly source: Extract<Source, { readonly type: 'stated' }> };

function renderStated({ source }: RenderStatedInput): readonly string[] {
  const { by, on } = source;

  if (by === undefined || on === undefined) {
    return [];
  }

  return [`Stated by ${by} on ${on}.`];
}

/** The source line under a clause heading. A stated clause with no author has none, as a hand-written one. */
function renderSource({ source }: RenderSourceInput): readonly string[] {
  switch (source.type) {
    case 'derived': {
      const from = source.from.replace(/\.$/v, '');

      return [`Derived from ${from}.`];
    }
    case 'observed': {
      return ['Observed.'];
    }
    case 'pack': {
      return ['Pack.'];
    }
    case 'stated': {
      return renderStated({ source });
    }
  }
}

/** The lines of one clause: its heading, its source line and its prose, each followed by a blank line. */
export function renderClause({ clause }: RenderClauseInput): readonly string[] {
  const sourceLines = renderSource({ source: clause.source });
  const prose = Option.liftPredicate(clause.prose ?? '', (text) => text.trim() !== '');
  const proseLines = Option.toArray(prose);

  return [`## ${clause.sentence}`, '', ...sourceLines.flatMap((line) => [line, '']), ...proseLines.flatMap((text) => [text.trim(), ''])];
}

