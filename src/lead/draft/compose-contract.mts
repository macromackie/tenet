/** Drafts the contract of one piece in one agent job, and emits it as a `contract` event. */

import { type AcceptInput, runLeadJob } from '../survey/index.mts';
import { acceptDraft } from './accept-draft.mts';
import { buildComposed } from './build-composed.mts';
import { buildDraftMessage } from './build-draft-message.mts';
import { chooseScope } from './choose-scope.mts';
import { DRAFT_INSTRUCTIONS } from './draft-instructions.mts';
import { readImportContracts } from './read-import-contracts.mts';
import { readPieceSource } from './read-piece-source.mts';
import { DRAFT_PARAMETERS } from './schemas.mts';
import type { ComposeContractInput, ComposeOutcome, DraftSubmission } from './types.mts';

/** A draft job prepared to run: its message, the scope the contract goes in, and the names in use. */
type Prepared = { readonly message: string; readonly scope: string; readonly takenNames: ReadonlySet<string> };

const SUBMIT_DESCRIPTION = 'Submit the drafted contract of this piece.';

/** Maximum model requests a draft job may spend before aborting without a submission. */
const DRAFT_MAX_REQUESTS = 10;

/** Builds the message from the piece's own source and the contracts of its imports. Imported source is never read. */
async function prepareDraft(input: ComposeContractInput): Promise<Prepared> {
  const { contracts, drafted, home, piece, required } = input;
  const all = [...contracts, ...drafted];
  const scope = chooseScope({ contracts: all, path: piece.path });
  const names = all.map((contract) => contract.name);
  const shown = await readPieceSource({ files: piece.files, root: home.root });
  const imported = readImportContracts({ contracts, drafted, imports: piece.imports });
  const message = buildDraftMessage({ imported, piece, required, scope, shown, takenNames: names });

  return { message, scope, takenNames: new Set(names) };
}

/**
 * Drafts one contract whose `governs` covers exactly the piece, with derived or observed clauses after any required
 * stated one. Emits the `create` change and returns it with the parsed contract.
 */
export async function composeContract(input: ComposeContractInput): Promise<ComposeOutcome> {
  const { files, home, piece, required } = input;
  const { message, scope, takenNames } = await prepareDraft(input);

  // Checks a submission against this piece.
  function accept({ value }: AcceptInput): DraftSubmission {
    return acceptDraft({ files, piece, required, scope, takenNames, value });
  }

  const job = `draft-${piece.path}`;
  const outcome = await runLeadJob({ accept, description: SUBMIT_DESCRIPTION, instructions: DRAFT_INSTRUCTIONS, job, maxRequests: DRAFT_MAX_REQUESTS, message, parameters: DRAFT_PARAMETERS, ports: input });

  if ('failed' in outcome) {
    return outcome;
  }

  const composed = buildComposed({ answer: outcome.accepted, home, piece, required, scope });

  input.emit({ change: composed.change, event: 'contract', name: composed.contract.name });

  return { composed, costUsd: outcome.costUsd };
}
