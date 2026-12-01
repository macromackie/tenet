/** Builds the message of one survey job: the folder, its neighbors and its files. */

import { MAX_LISTED_FOLDERS } from './constants.mts';
import { type ShownFile, showFile } from './job/index.mts';
import type { Batch } from './types.mts';

/** A subfolder and how many surveyed files it holds. */
export type FolderCount = { readonly files: number; readonly folder: string };

/** Input of `buildSurveyMessage`. `folders` lists every project folder that holds surveyed files. */
type BuildSurveyMessageInput = {
  readonly batch: Batch;
  readonly folders: readonly string[];
  readonly shown: readonly ShownFile[];
  readonly subfolders: readonly FolderCount[];
};

const NONE = 'none';
const ROOT_NAME = '(the project root)';
const WHOLE = 'This job holds every surveyed file of this folder, so the folder may be one piece.';
const PART = 'This folder is too large for one job. This job holds part of it, so the folder may not be one piece.';
const ROOT_PART = 'Files at the project root are pieces of their own or not code. The root may not be one piece.';

type ReadScopeLineInput = { readonly batch: Batch };

type ReadListLineInput = { readonly folders: readonly string[] };

function readScopeLine({ batch }: ReadScopeLineInput): string {
  if (batch.folder === '') {
    return ROOT_PART;
  }

  if (batch.isWhole) {
    return WHOLE;
  }

  return PART;
}

/** Input of `readFolderName`: the batch, as for `readScopeLine`. */
type ReadFolderNameInput = ReadScopeLineInput;

function readFolderName({ batch }: ReadFolderNameInput): string {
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

type ReadSubLineInput = { readonly subfolders: readonly FolderCount[] };

function readSubLine({ subfolders }: ReadSubLineInput): string {
  if (subfolders.length === 0) {
    return NONE;
  }

  return subfolders.map((sub) => `${sub.folder} (${String(sub.files)} files)`).join(', ');
}

/** The message lists the folder, its subfolders, the project's folders for naming imports, and every file. */
export function buildSurveyMessage({ batch, folders, shown, subfolders }: BuildSurveyMessageInput): string {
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
