/** The pruning rule: a conversation folder belongs to one run, and a new run starts it afresh. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Schema } from 'effect';
import { readIfPresent } from '../read-if-present.mts';

/** The file that names the run a conversation folder belongs to. */
const OWNER_FILE = 'run.json';

const Owner = Schema.Struct({ run: Schema.String });
type Owner = typeof Owner.Type;

const OwnerJson = Schema.fromJsonString(Owner);
const decodeOwner = Schema.decodeUnknownOption(OwnerJson, { onExcessProperty: 'error' });

type ReadOwnerInput = { readonly file: string };

async function readOwner({ file }: ReadOwnerInput): Promise<Option.Option<Owner>> {
  const reading = readFile(file, 'utf-8');
  const text = await readIfPresent({ reading });

  return Option.flatMap(text, (shown) => decodeOwner(shown));
}

/** Input of `pruneConversation`. */
type PruneConversationInput = { readonly directory: string; readonly run: string };

/**
 * Keeps `directory` only when it belongs to `run`, so a killed run resumes from it. Otherwise the folder is deleted and
 * started again: its forks belong to an older run that can no longer resume, and the base holds only the brief, which
 * the next job rebuilds. So a conversation folder holds at most one run's forks.
 */
export async function pruneConversation({ directory, run }: PruneConversationInput): Promise<void> {
  const file = join(directory, OWNER_FILE);
  const owner = await readOwner({ file });

  if (Option.isSome(owner) && owner.value.run === run) {
    return;
  }

  await rm(directory, { force: true, recursive: true });
  await mkdir(directory, { recursive: true });

  const written = JSON.stringify({ run });

  await writeFile(file, written, 'utf-8');
}
