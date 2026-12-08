/** The gate's case inspector, built on the case edits of `cases/`. */
import { readFile } from 'node:fs/promises';
import { Effect, Option, Result } from 'effect';
import { type EditedFile, EditError, findUngovernedAdd, readCaseEdits, settle } from '../../cases/index.mts';
import type { CaseStatus, InspectCase, InspectCaseInput } from '../../gate/index.mts';
import type { Contract, Edit } from '../../protocol/index.mts';

/** The edited files of a case are compared one after another. */
const COMPARE_CONCURRENCY = 1;

/** Input of `buildInspectCase`. `stateDirectory` is left out of every view. */
type BuildInspectCaseInput = { readonly contract: Contract; readonly root: string; readonly stateDirectory: string };

/** Input of `isFileChanged`: one edited file. */
type IsFileChangedInput = EditedFile;

/** Tells whether one edited file differs from the project's own file. An added file is a change. */
async function isFileChanged({ file, isAdded, text }: IsFileChangedInput): Promise<boolean> {
  if (isAdded) {
    return true;
  }

  const original = await readFile(file);
  const edited = Buffer.from(text, 'utf-8');

  return !original.equals(edited);
}

/** Input of `inspectEdits`. */
type InspectEditsInput = BuildInspectCaseInput & { readonly edits: readonly Edit[] };

/**
 * Applies edits to the texts of the files they name, as the case's view would show them, and compares each with the
 * project's file. It reads only those files and writes nothing.
 */
async function inspectEdits({ contract, edits, root, stateDirectory }: InspectEditsInput): Promise<CaseStatus> {
  async function readEdits(): Promise<readonly EditedFile[]> {
    return await readCaseEdits({ edits, root, scope: contract.scope, stateDirectory });
  }

  const read = await settle({ run: readEdits });

  if (Result.isFailure(read) && read.failure instanceof EditError) {
    return 'stale';
  }

  const edited = Result.getOrThrow(read);
  const changes = Effect.forEach(edited, (file) => Effect.promise(async () => await isFileChanged(file)), { concurrency: COMPARE_CONCURRENCY });
  const changed = await Effect.runPromise(changes);

  if (changed.includes(true)) {
    return 'applies';
  }

  return 'unchanged';
}

/**
 * Builds the `InspectCase` of one contract. A tree case applies. A case with no edits is the code as it is, so it
 * changes nothing. Otherwise an edit that adds a file no `governs` glob matches, or an edit that does not apply, makes
 * the case stale, and edits that leave every file as it was make it unchanged.
 */
export function buildInspectCase({ contract, root, stateDirectory }: BuildInspectCaseInput): InspectCase {
  return async function inspectCase({ case: exam }: InspectCaseInput): Promise<CaseStatus> {
    const edits = exam.edits ?? [];

    if (exam.tree !== undefined) {
      return 'applies';
    }

    if (edits.length === 0) {
      return 'unchanged';
    }

    const ungoverned = findUngovernedAdd({ edits, governs: contract.governs });

    if (Option.isSome(ungoverned)) {
      return 'stale';
    }

    return await inspectEdits({ contract, edits, root, stateDirectory });
  };
}
