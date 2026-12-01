import { Result } from 'effect';
import { hashBytes } from '../../cases/index.mts';
import type { Event } from '../../protocol/index.mts';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import type { KeptFix, PatchedFiles } from './types.mts';

/** Input of `buildPatchEvents`. `kept` are the fixes in the order they were kept. */
type BuildPatchEventsInput = { readonly kept: readonly KeptFix[]; readonly root: string };

type BuildFixEventInput = { readonly files: PatchedFiles; readonly fix: KeptFix };

/** The hash of a file's text, as the contract format hashes file bytes. */
function hashText(text: string): string {
  const bytes = Buffer.from(text, 'utf-8');

  return hashBytes({ bytes });
}

/** The `patch` event of one fix: each file it touches with its new content and the hash of the text it was made from. */
function buildFixEvent({ files, fix }: BuildFixEventInput): Event {
  const touched = [...files].filter(([path]) => fix.edits.some((edit) => edit.path === path));
  const ownFiles: PatchedFiles = new Map(touched);
  const patched = touched.map(([path, file]) => ({ content: file.after, original: hashText(file.before), path }));
  const targets = [fix.target, ...fix.covered];
  const fixes = targets.map((target) => ({ clause: target.clause.id, contract: target.contract.name }));
  const diff = buildUnifiedDiff({ files: ownFiles });

  return { accepted_by: fix.acceptedBy, diff, event: 'patch', files: patched, fixes };
}

/** The files as the next fix starts from them: each one's text before is the text the earlier fixes left. */
function buildRebasedFiles(files: PatchedFiles): PatchedFiles {
  const entries = [...files].map(([path, file]) => [path, { after: file.after, before: file.after }] as const);

  return new Map(entries);
}

/**
 * Builds one `patch` event per kept fix, in order. Each fix is applied on top of the ones before it, so a file two
 * fixes touch appears in both, and the second's `original` is the hash of the text the first left.
 */
export async function buildPatchEvents({ kept, root }: BuildPatchEventsInput): Promise<readonly Event[]> {
  const events: Event[] = [];
  let baseFiles: PatchedFiles = new Map();

  for (const fix of kept) {
    const rebasedFiles = buildRebasedFiles(baseFiles);

    // oxlint-disable-next-line no-await-in-loop -- Each fix is applied to the text the fixes before it left.
    const applied = await applyPatchEdits({ base: rebasedFiles, edits: fix.edits, root });
    const files = Result.getOrThrow(applied);
    const event = buildFixEvent({ files, fix });

    events.push(event);

    baseFiles = files;
  }

  return events;
}
