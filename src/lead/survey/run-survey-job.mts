/** Runs one survey job: one folder batch shown to the lead model, which submits its pieces. */

import { deriveClauseId } from '../../protocol/index.mts';
import { acceptSurvey, SURVEY_PARAMETERS } from './accept-survey.mts';
import { MAX_FILE_BYTES } from './constants.mts';
import { type AcceptInput, type LeadJobOutcome, type LeadPorts, readShownFiles, runLeadJob, type ShownFile, showFile } from './job/index.mts';
import type { PathIndex } from './paths/index.mts';
import type { Batch, FolderCount, SurveySubmission } from './types.mts';

/** Input of `runSurveyJob`. `folders` maps each folder that holds surveyed files to its immediate subfolders. */
export type RunSurveyJobInput = {
  readonly batch: Batch;
  readonly folders: ReadonlyMap<string, readonly FolderCount[]>;
  readonly index: PathIndex;
  readonly ports: LeadPorts;
  readonly root: string;
};

type BuildSurveyMessageInput = {
  readonly batch: Batch;
  readonly folders: readonly string[];
  readonly shown: readonly ShownFile[];
  readonly subfolders: readonly FolderCount[];
};

type ReadBatchInput = { readonly batch: Batch };
type ReadListLineInput = { readonly folders: readonly string[] };
type ReadSubLineInput = { readonly subfolders: readonly FolderCount[] };

const MAX_LISTED_FOLDERS = 200;
const ROOT_JOB = 'root';
const SUBMIT_DESCRIPTION = 'Submit the pieces of this job: every file once, as a piece or as not code.';
const NONE = 'none';
const ROOT_NAME = '(the project root)';
const WHOLE = 'This job holds every surveyed file of this folder, so the folder may be one piece.';
const PART = 'This folder is too large for one job. This job holds part of it, so the folder may not be one piece.';
const ROOT_PART = 'Files at the project root are pieces of their own or not code. The root may not be one piece.';

const SURVEY_INSTRUCTIONS = `You sort code into pieces for Tenet. A piece is one file or one folder, and it is exactly one of four kinds.

- function: logic with no input or output and no hidden state. Its output depends only on its input. Parsers, \
formatters, validators, pure calculations and data transforms are functions.
- machine: stateful logic written as an explicit state machine: named states, events and transitions. A reducer, a \
workflow with a status field, or a protocol handler with a transition table is a machine.
- boundary: the only code that touches the outside world: the network, a database, files, the clock, randomness, \
environment variables, processes, or a model. An entry point (a main function, a command line, a request handler) is a \
boundary.
- package: a folder with a public surface. Its files mostly re-export, wire or configure the rest, and what matters is \
what it exports and what it may import. Only a folder can be a package.

If a file mixes kinds, for example pure logic and file access in one file, mark it mixed. Give a reason that names what \
is mixed, and a split: two or more new paths with one kind each, such as src/report.ts becoming src/report-format.ts \
(function) and src/report-write.ts (boundary). Nothing is moved: the split is only a proposal.

You are shown the files of one folder, with their contents. For each file decide one of:

1. A piece of its own: path is the file.
2. Not code: documentation, data, images, lock files, generated output, build settings. List it in not_code.

When the message says the folder may be one piece, and its files only make sense together (one module split over \
several files, or a package whose files are its surface), you may instead submit a single piece whose path is the \
folder. It then covers every file under that folder, including subfolders, and not_code stays empty.

For each piece list imports: the project paths of the files or folders its code uses from inside this project. Read \
them off the import statements, includes, requires or module references, whatever the language calls them, and write \
them as project paths relative to the project root, without a leading ./ (for example src/money/round.ts or \
src/money). Leave out libraries from outside the project, standard libraries, and the piece itself. If you cannot \
tell where an import points, call read on the candidate file before you guess.

Every file of the batch must appear exactly once: as a piece path or in not_code. Use reason for any piece whose kind \
is not obvious, and leave it empty otherwise. split is empty unless the kind is mixed.

Call submit once with all pieces. If submit returns an error, fix exactly what it names and call submit again.`;

function readScopeLine({ batch }: ReadBatchInput): string {
  if (batch.folder === '') {
    return ROOT_PART;
  }

  if (batch.isWhole) {
    return WHOLE;
  }

  return PART;
}

function readFolderName({ batch }: ReadBatchInput): string {
  if (batch.folder === '') {
    return ROOT_NAME;
  }

  return batch.folder;
}

/** The list of project folders, cut to its bound, with a count of the folders left out. */
function readListLine({ folders }: ReadListLineInput): string {
  const listed = folders.slice(0, MAX_LISTED_FOLDERS);
  const more = folders.length - listed.length;

  if (more > 0) {
    return `Project folders, for naming imports (${String(more)} more not listed): ${listed.join(', ')}`;
  }

  return `Project folders, for naming imports: ${listed.join(', ')}`;
}

function readSubLine({ subfolders }: ReadSubLineInput): string {
  if (subfolders.length === 0) {
    return NONE;
  }

  return subfolders.map((sub) => `${sub.folder} (${String(sub.files)} files)`).join(', ');
}

/** The message lists the folder, its subfolders, the project's folders for naming imports, and every file. */
function buildSurveyMessage({ batch, folders, shown, subfolders }: BuildSurveyMessageInput): string {
  const subLine = readSubLine({ subfolders });
  const files = shown.map((file) => showFile({ file }));

  return [
    `Folder: ${readFolderName({ batch })}`,
    readScopeLine({ batch }),
    `Subfolders, surveyed in later jobs: ${subLine}`,
    readListLine({ folders }),
    `Files of this job: ${batch.files.join(', ')}`,
    '',
    ...files,
  ].join('\n');
}

/** A job name that is the same for the same batch in every run, so a resumed run finds its saved job. */
function readJobName({ batch }: ReadBatchInput): string {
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
