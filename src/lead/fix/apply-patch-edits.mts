import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Result } from 'effect';
import { applyTextEdit, settle } from '../../cases/index.mts';
import type { Edit } from '../../protocol/index.mts';
import type { PatchedFiles } from './types.mts';

/** Input of `applyPatchEdits`. Edit paths are relative to `root`, and `base` holds texts earlier edits produced. */
type ApplyPatchEditsInput = { readonly base?: PatchedFiles; readonly edits: readonly Edit[]; readonly root: string };

type ReadTextsInput = { readonly edit: Edit; readonly files: PatchedFiles; readonly root: string };
type FileTexts = { readonly after: string; readonly before: string };

const NO_FILES: ReadonlyMap<string, FileTexts> = new Map();

/** The text of a file as earlier edits left it, read from the project the first time. */
async function readTexts({ edit, files, root }: ReadTextsInput): Promise<FileTexts> {
  const known = files.get(edit.path);

  if (known !== undefined) {
    return known;
  }

  const file = join(root, edit.path);
  const text = await readFile(file, 'utf-8');

  return { after: text, before: text };
}

/** Applies one edit to the in-memory text of its file, and returns the files with that text replaced. */
async function applyOne(input: ReadTextsInput): Promise<PatchedFiles> {
  const texts = await readTexts(input);
  const after = applyTextEdit({ current: texts.after, edit: input.edit });
  const changed = [input.edit.path, { after, before: texts.before }] as const;

  return new Map([...input.files, changed]);
}

type ApplyNthInput = ReadTextsInput & { readonly index: number };

/** Applies the edit at `index`, and turns a throw into a reason that names the edit. */
async function applyNth({ edit, files, index, root }: ApplyNthInput): Promise<Result.Result<PatchedFiles, string>> {
  async function run(): Promise<PatchedFiles> {
    return await applyOne({ edit, files, root });
  }

  const applied = await settle({ run });
  const path = JSON.stringify(edit.path);

  return Result.mapError(applied, (error) => `edit ${String(index + 1)} in ${path} does not apply: ${error.message}`);
}

/**
 * Applies edits in order to texts in memory, never to the project, and returns each touched file before and after.
 * An edit that does not apply, or names a file that cannot be read, fails with a reason that names it.
 */
export async function applyPatchEdits({ base = NO_FILES, edits, root }: ApplyPatchEditsInput): Promise<Result.Result<PatchedFiles, string>> {
  let files = base;

  for (const [index, edit] of edits.entries()) {
    // oxlint-disable-next-line no-await-in-loop -- Each edit sees the text that the edits before it produced.
    const applied = await applyNth({ edit, files, index, root });

    if (Result.isFailure(applied)) {
      return applied;
    }

    files = applied.success;
  }

  return Result.succeed(files);
}
