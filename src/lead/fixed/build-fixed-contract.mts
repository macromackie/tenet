/** Builds one fixed contract: one stated clause and the checks its keeper runs. */

import { Option } from 'effect';
import { hashBytes } from '../../cases/index.mts';
import { type CheckEntry, type Contract, deriveClauseId, type DraftClause, type Kind } from '../../protocol/index.mts';
import { renderContract } from '../draft/index.mts';
import { type ContractHome, readContractDirectory } from '../survey/index.mts';

/** Input of `buildFixedContract`. `governed` lists the project files the `governs` globs match today. */
type BuildFixedContractInput = {
  readonly checks: readonly CheckEntry[];
  readonly description: string;
  readonly governed: readonly string[];
  readonly governs: readonly string[];
  readonly home: ContractHome;
  readonly name: string;
  readonly sentence: string;
  readonly title: string;
};

const ENCODER = new TextEncoder();

/**
 * A stated contract at the project root with no author or date, since the settings state it. Its receipt lists the
 * checks, settled by script. It has no kind, notes or pack, and nothing writes it to the tree.
 */
export function buildFixedContract(input: BuildFixedContractInput): Contract {
  const { checks, description, governed, governs, home, name, sentence, title } = input;
  const clause: DraftClause = { sentence, source: { type: 'stated' } };
  const kind = Option.none<Kind>();
  const { document, lines } = renderContract({ clauses: [clause], description, governs, kind, name, title });
  const id = deriveClauseId({ sentence });
  const line = lines.at(0) ?? 0;
  const bytes = ENCODER.encode(sentence);
  const entry = { checks, sentence: hashBytes({ bytes }), settled_by: 'script' } as const;
  const receipt = { clauses: { [id]: entry }, contract: name, schema: 'tenet.receipt/1' } as const;

  return {
    clauses: [{ id, line, prose: '', sentence, source: clause.source }],
    description,
    dir: readContractDirectory({ home, name, scope: '' }),
    document,
    governed,
    governs,
    kind: null,
    name,
    notes: null,
    pack: null,
    receipt,
    scope: '',
    title,
  };
}
