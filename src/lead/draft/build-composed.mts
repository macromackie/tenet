/** Builds the `create` change and the parsed contract from an accepted draft. */

import { Option } from 'effect';
import { type Clause, type Contract, deriveClauseId, type DraftClause, type Source } from '../../protocol/index.mts';
import { type ContractHome, readContractDirectory } from '../survey/index.mts';
import { renderContract } from './render-contract.mts';
import type { Composed, DraftPiece, DraftSubmission, SubmittedClause } from './types.mts';

/** Input of `buildComposed`. `required` is the stated clause a person gave, which comes first. */
type BuildComposedInput = {
  readonly answer: DraftSubmission;
  readonly home: ContractHome;
  readonly piece: DraftPiece;
  readonly required: Option.Option<DraftClause>;
  readonly scope: string;
};

type ConvertClauseInput = { readonly clause: SubmittedClause };

/** Input of `readSource`: one submitted clause, as for `convertClause`. */
type ReadSourceInput = ConvertClauseInput;

/** The source of a submitted clause, which was checked to be derived or observed. */
function readSource({ clause }: ReadSourceInput): Source {
  if (clause.source === 'derived') {
    return { from: clause.from.trim(), type: 'derived' };
  }

  return { type: 'observed' };
}

/** A submitted clause as the protocol writes it. */
function convertClause({ clause }: ConvertClauseInput): DraftClause {
  const prose = clause.prose.trim();
  const source = readSource({ clause });

  if (prose === '') {
    return { sentence: clause.sentence, source };
  }

  return { prose, sentence: clause.sentence, source };
}

/** The clauses keep the order they will have in the file, so their ids and heading lines match what the CLI writes. */
export function buildComposed({ answer, home, piece, required, scope }: BuildComposedInput): Composed {
  const { description, governs, kind, name, title } = answer;
  const drafted = answer.clauses.map((clause) => convertClause({ clause }));
  const clauses = [...Option.toArray(required), ...drafted];
  const sorted = Option.some(kind);
  const rendered = renderContract({ clauses, description, governs, kind: sorted, name, title });
  const directory = readContractDirectory({ home, name, scope });

  const parsed = [...clauses.entries()].map(([index, clause]): Clause => {
    const id = deriveClauseId({ sentence: clause.sentence });
    const line = rendered.lines.at(index) ?? 0;

    return { id, line, prose: clause.prose ?? '', sentence: clause.sentence, source: clause.source };
  });

  const contract: Contract = {
    clauses: parsed,
    description,
    dir: directory,
    document: rendered.document,
    governed: piece.files,
    governs,
    kind,
    name,
    notes: null,
    pack: null,
    receipt: null,
    scope,
    title,
  };

  return { change: { create: { clauses, description, dir: directory, governs, kind, name, title } }, contract };
}
