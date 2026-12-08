import { readFile } from 'node:fs/promises';
import { Option, Result } from 'effect';
import type { Edit } from '../protocol/index.mts';
import { applyTextEdit } from './apply-text-edit.mts';
import { EditError } from './edit-error.mts';
import { CONTRACTS_DIRECTORY } from './folders/index.mts';
import { type PlannedFile, planEditFile } from './plan-edit-file.mts';
import { settle } from './settle.mts';
import { TextEditError } from './text-edit-error.mts';

/** Says whether a view shows a file, given its real absolute path. */
type IsFileShown = (input: Readonly<{ file: string }>) => boolean;

/**
 * Input of the edit engine. `directory` is the scope folder, and edit paths are relative to it. `isShown` says whether the
 * view shows a file, so an edit of a file the view leaves out fails as an edit of a missing file, and no file is added
 * where the view hides it.
 */
type ApplyEditsInput = Readonly<{ directory: string; edits: readonly Edit[]; isShown: IsFileShown }>;

/** One edited file: its real absolute path, whether an edit added it, and its text after every edit. */
export type EditedFile = Readonly<{ file: string; isAdded: boolean; text: string }>;

type Reason = Readonly<{ message: string }>;
type Texts = ReadonlyMap<string, EditedFile>;
type FailEditInput = Readonly<{ index: number; path: string; reason: Reason }>;
type PlanFileInput = Readonly<{ directory: string; index: number; path: string }>;
type AddFileInput = Readonly<{ edit: Edit; index: number; isShown: IsFileShown; planned: PlannedFile; texts: Texts }>;
type ReadCurrentInput = AddFileInput;
type ReadAddProblemInput = Readonly<{ isShown: IsFileShown; path: string; planned: PlannedFile; texts: Texts }>;
type ApplyOneEditInput = Readonly<{ directory: string; edit: Edit; index: number; isShown: IsFileShown; texts: Texts }>;

function failEdit({ index, path, reason }: FailEditInput): EditError {
  const message = `edit ${JSON.stringify(index + 1)} in ${JSON.stringify(path)}: ${reason.message}`;

  return new EditError({ index, message, path });
}

function readEditReason(error: unknown): Reason {
  if (error instanceof TextEditError) {
    return { message: error.message };
  }

  return { message: 'the edit could not be applied' };
}

async function planFile({ directory, index, path }: PlanFileInput): Promise<PlannedFile> {
  const planned = await planEditFile({ directory, path });

  if (Result.isFailure(planned)) {
    throw failEdit({ index, path, reason: { message: planned.failure } });
  }

  return planned.success;
}

/** Why an empty find may not add its file: something is there, the path is Tenet's, or the view hides it. */
function readAddProblem({ isShown, path, planned, texts }: ReadAddProblemInput): Option.Option<string> {
  if (planned.isPresent || texts.has(planned.file)) {
    return Option.some('the file already exists; an empty find adds a new file, so copy find text from this one to change it');
  }

  if (planned.isBlocked) {
    return Option.some('a folder on the way is a file or a broken link');
  }

  if (path.split('/').includes(CONTRACTS_DIRECTORY)) {
    return Option.some(`Tenet owns every ${CONTRACTS_DIRECTORY} folder, so an edit adds no file there`);
  }

  if (!isShown({ file: planned.file })) {
    return Option.some('the view hides this path');
  }

  return Option.none();
}

/** An empty find adds its file, with `replace` as its whole text. */
function addFile({ edit, index, isShown, planned, texts }: AddFileInput): EditedFile {
  const problem = readAddProblem({ isShown, path: edit.path, planned, texts });

  if (Option.isSome(problem)) {
    throw failEdit({ index, path: edit.path, reason: { message: problem.value } });
  }

  return { file: planned.file, isAdded: true, text: edit.replace };
}

/** The file as the edits before this one left it, or as the project holds it. */
async function readCurrent({ edit, index, isShown, planned, texts }: ReadCurrentInput): Promise<EditedFile> {
  const known = texts.get(planned.file);

  if (known !== undefined) {
    return known;
  }

  if (!planned.isPresent || !isShown({ file: planned.file })) {
    throw failEdit({ index, path: edit.path, reason: { message: 'the file does not exist' } });
  }

  async function readSource(): Promise<string> {
    return await readFile(planned.file, 'utf-8');
  }

  const read = await settle({ run: readSource });

  if (Result.isFailure(read)) {
    throw failEdit({ index, path: edit.path, reason: { message: 'the file could not be read' } });
  }

  return { file: planned.file, isAdded: false, text: read.success };
}

async function applyOneEdit({ directory, edit, index, isShown, texts }: ApplyOneEditInput): Promise<EditedFile> {
  const planned = await planFile({ directory, index, path: edit.path });

  if (edit.find.length === 0) {
    return addFile({ edit, index, isShown, planned, texts });
  }

  const current = await readCurrent({ edit, index, isShown, planned, texts });

  function applyEdit(): string {
    return applyTextEdit({ current: current.text, edit });
  }

  const applied = Result.try({ catch: readEditReason, try: applyEdit });

  if (Result.isFailure(applied)) {
    throw failEdit({ index, path: edit.path, reason: applied.failure });
  }

  return { ...current, text: applied.success };
}

/**
 * Apply edits in order to the files under `directory`, and return each edited file's text once every edit has applied. An
 * edit with an empty find adds a file that does not exist yet. No file is written, so the caller decides where the
 * edited files go.
 */
export async function applyEdits({ directory, edits, isShown }: ApplyEditsInput): Promise<readonly EditedFile[]> {
  const texts = new Map<string, EditedFile>();

  for (const [index, edit] of edits.entries()) {
    // oxlint-disable-next-line no-await-in-loop -- Each edit sees the text that the edits before it produced.
    const edited = await applyOneEdit({ directory, edit, index, isShown, texts });

    texts.set(edited.file, edited);
  }

  return [...texts.values()];
}
