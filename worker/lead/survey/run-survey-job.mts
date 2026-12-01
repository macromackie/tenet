/** Runs one survey job: one folder batch shown to the lead model, which submits its pieces. */

import { deriveClauseId } from '../../protocol/index.mts';
import { acceptSurvey } from './accept-survey.mts';
import { buildSurveyMessage, type FolderCount } from './build-survey-message.mts';
import { MAX_FILE_BYTES } from './constants.mts';
import { type AcceptInput, type LeadJobOutcome, type LeadPorts, readShownFiles, runLeadJob } from './job/index.mts';
import type { PathIndex } from './paths/index.mts';
import { SURVEY_PARAMETERS } from './schemas.mts';
import { SURVEY_INSTRUCTIONS } from './survey-instructions.mts';
import type { Batch, SurveySubmission } from './types.mts';

/** Input of `runSurveyJob`. `folders` maps each folder that holds surveyed files to its immediate subfolders. */
export type RunSurveyJobInput = {
  readonly batch: Batch;
  readonly folders: ReadonlyMap<string, readonly FolderCount[]>;
  readonly index: PathIndex;
  readonly ports: LeadPorts;
  readonly root: string;
};

type ReadJobNameInput = { readonly batch: Batch };

const ROOT_JOB = 'root';
const SUBMIT_DESCRIPTION = 'Submit the pieces of this job: every file once, as a piece or as not code.';

/** A job name that is the same for the same batch in every run, so a resumed run finds its saved job. */
function readJobName({ batch }: ReadJobNameInput): string {
  const slug = deriveClauseId({ sentence: batch.folder });

  if (slug === '') {
    return `survey-${ROOT_JOB}-${String(batch.part)}`;
  }

  return `survey-${slug}-${String(batch.part)}`;
}

/** Shows the batch's files, each cut to its bound, and runs the job to an accepted submission. */
export async function runSurveyJob(input: RunSurveyJobInput): Promise<LeadJobOutcome<SurveySubmission>> {
  const { batch, folders, index, ports, root } = input;
  const shown = await readShownFiles({ files: batch.files, maxFileBytes: MAX_FILE_BYTES, root });
  const subfolders = folders.get(batch.folder) ?? [];
  const listed = [...folders.keys()].filter((folder) => folder !== '');
  const message = buildSurveyMessage({ batch, folders: listed, shown, subfolders });
  const job = readJobName({ batch });

  // Checks a submission against this batch.
  function accept({ value }: AcceptInput): SurveySubmission {
    return acceptSurvey({ batch, index, value });
  }

  return await runLeadJob({
    accept,
    description: SUBMIT_DESCRIPTION,
    instructions: SURVEY_INSTRUCTIONS,
    job,
    message,
    parameters: SURVEY_PARAMETERS,
    ports,
  });
}
