import { join, resolve } from 'node:path';
import { Option } from 'effect';
import { copyTree } from '../copy-tree.mts';
import { DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY } from '../folders/index.mts';
import { readEntry } from '../read-entry.mts';
import { ViewError } from '../view-error.mts';
import { isAnswerEntry } from './is-answer-entry.mts';
import type { BuildViewInput, SkipEntryInput, StatePlace } from './view-types.mts';

const GIT_DIRECTORY = '.git';

/** Input of `copyCaseFiles`: the view asked for, the real project root, the scope, the state's place and the upper layer. */
type CopyCaseFilesInput = Readonly<{ input: BuildViewInput; root: string; scope: string; state: StatePlace; upper: string }>;

/** Whether `path` is a folder and no link, and false when it is missing. */
async function isFolder(path: string): Promise<boolean> {
  const found = await readEntry({ path, shouldFollow: false });

  return Option.exists(found, (info) => info.isDirectory());
}

/** A tree is copied without `.git` and without the answers of any contract it holds, and may hold no link. */
function isTreeSkipped(entry: SkipEntryInput): boolean {
  return entry.name === GIT_DIRECTORY || isAnswerEntry(entry);
}

/** Input of `copyCaseTree`: the fields it reads of `CopyCaseFilesInput`. */
type CopyCaseTreeInput = Pick<CopyCaseFilesInput, 'input' | 'root' | 'scope' | 'upper'>;

async function copyCaseTree({ input, root, scope, upper }: CopyCaseTreeInput): Promise<void> {
  if (Option.isNone(input.tree)) {
    return;
  }

  const source = resolve(root, input.tree.value);

  if (!(await isFolder(source))) {
    const message = `the tree ${JSON.stringify(input.tree.value)} is not a folder, or is a link`;

    throw new ViewError({ message });
  }

  const target = join(upper, scope);

  await copyTree({ isSkipped: isTreeSkipped, shouldRefuseLinks: true, source, target });
}

/** Input of `copyOutsidePrivate`: the fields it reads of `CopyCaseFilesInput`. */
type CopyOutsidePrivateInput = Pick<CopyCaseFilesInput, 'state' | 'upper'>;

/**
 * A private run whose state directory lies outside the project keeps its contract folders there, so the view holds a
 * copy of that `private/` folder, without the exam's answers, under the project's default state directory.
 */
async function copyOutsidePrivate({ state, upper }: CopyOutsidePrivateInput): Promise<void> {
  const source = Option.map(state.outside, (outside) => join(outside, PRIVATE_DIRECTORY));

  if (Option.isSome(source) && (await isFolder(source.value))) {
    const target = join(upper, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY);

    await copyTree({ isSkipped: isAnswerEntry, source: source.value, target });
  }
}

/** Copy a case's tree into the upper layer at the scope, and a private run's contract folders that lie outside the project. */
export async function copyCaseFiles(fill: CopyCaseFilesInput): Promise<void> {
  await copyOutsidePrivate(fill);
  await copyCaseTree(fill);
}
