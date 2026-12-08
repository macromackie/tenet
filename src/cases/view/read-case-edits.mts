import { Option } from 'effect';
import type { Edit } from '../../protocol/index.mts';
import type { EditedFile } from '../apply-edits.mts';
import { editViewFiles } from './edit-view-files.mts';
import { readViewRule } from './read-view-rule.mts';

/** Input of `readCaseEdits`: the case's edits, the project root, the scope and the run's state directory. */
type ReadCaseEditsInput = Readonly<{ edits: readonly Edit[]; root: string; scope: string; stateDirectory: string }>;

/**
 * The files a case's edits change, as the view of the case would show them, without building the view: it reads the
 * edited files and writes nothing. A failed edit throws `EditError`.
 */
export async function readCaseEdits({ edits, root, scope, stateDirectory }: ReadCaseEditsInput): Promise<readonly EditedFile[]> {
  const tree = Option.none<string>();
  const rule = await readViewRule({ input: { root, scope, stateDirectory, tree } });

  return await editViewFiles({ edits, isSkipped: rule.isSkipped, root: rule.root, scope: rule.scope });
}
