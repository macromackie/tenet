/** Runs the one agent job that decides where a required sentence goes. */

import type { Option } from 'effect';
import { type Contract, deriveClauseId } from '../../protocol/index.mts';
import type { DraftPiece } from '../draft/index.mts';
import { type AcceptInput, type LeadJobOutcome, type LeadPorts, runLeadJob } from '../survey/index.mts';
import { acceptPlace } from './accept-place.mts';
import { buildPlaceMessage } from './build-place-message.mts';
import { PLACE_INSTRUCTIONS } from './place-instructions.mts';
import { PLACE_PARAMETERS } from './schemas.mts';
import type { PlaceSubmission } from './types.mts';

/** Input of `decidePlacement`. `piece` is what the required path names, when a path was given. */
type DecidePlacementInput = {
  readonly contracts: readonly Contract[];
  readonly piece: Option.Option<DraftPiece>;
  readonly ports: LeadPorts;
  readonly sentence: string;
};

const SUBMIT_DESCRIPTION = 'Submit where the required sentence goes.';

/** The job is named after the sentence's id, so the same request names the same job in every run. */
export async function decidePlacement({ contracts, piece, ports, sentence }: DecidePlacementInput): Promise<LeadJobOutcome<PlaceSubmission>> {
  const message = buildPlaceMessage({ contracts, piece, sentence });
  const job = `place-${deriveClauseId({ sentence })}`;

  // Checks a decision against the contracts and the path.
  function accept({ value }: AcceptInput): PlaceSubmission {
    return acceptPlace({ contracts, piece, sentence, value });
  }

  return await runLeadJob({ accept, description: SUBMIT_DESCRIPTION, instructions: PLACE_INSTRUCTIONS, job, message, parameters: PLACE_PARAMETERS, ports });
}
