/** Applying verified `patch` events to project source files only when original file hashes still match. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { buildIoProblem, hashOptionalFile } from '../../contracts/index.mts';
import type { Failure, FileOutcome, PatchedFile } from '../../report/index.mts';
import { buildDecisionKey } from '../build-decision-key.mts';
import { buildDocumentFailure, buildProtocolFailure } from '../failure/index.mts';
import type { ClauseEvent } from '../settle-contracts.mts';
import type { FoldHandle, PatchEvent } from './types.mts';

/** Path segments refused inside any patched project file path. */
const REFUSED_PATH_SEGMENTS: ReadonlySet<string> = new Set(['', '.', '..', '.git']);

/** Input of `applyPatchEvent`. */
type ApplyPatchEventInput = Readonly<{ fold: FoldHandle; patch: PatchEvent }>;

type PatchFileEntry = PatchEvent['files'][number];
type WritePatchFileInput = Readonly<{ file: PatchFileEntry; root: string }>;
type SavePatchContentInput = Readonly<{ content: string; disk: string; path: string }>;
type PathCheckInput = Readonly<{ path: string }>;
type DecideOutcomeInput = Readonly<{ current: Option.Option<string>; original: Option.Option<string> }>;
type HoldFixedInput = Readonly<{ fold: FoldHandle; patch: PatchEvent; written: readonly PatchedFile[] }>;
type RecordOutcomeInput = Readonly<{ fold: FoldHandle; outcome: FileOutcome; path: string }>;
type FileWriteOutcome = Readonly<{ file: PatchFileEntry; written: Result.Result<FileOutcome, Failure> }>;
type CollectPatchInput = Readonly<{ fold: FoldHandle; outcomes: readonly FileWriteOutcome[] }>;

function isProjectPath({ path }: PathCheckInput): boolean {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\')) {
    return false;
  }

  return path.split('/').every((segment) => !REFUSED_PATH_SEGMENTS.has(segment));
}

function decideFileOutcome({ current, original }: DecideOutcomeInput): FileOutcome {
  if (Option.isSome(original) && Option.isSome(current) && current.value === original.value) {
    return 'applied';
  }

  if (Option.isNone(original) && Option.isNone(current)) {
    return 'created';
  }

  return 'left_alone';
}

async function savePatchContent({ content, disk, path }: SavePatchContentInput): Promise<Result.Result<void, Failure>> {
  async function saveFile(): Promise<void> {
    const parent = dirname(disk);

    await mkdir(parent, { recursive: true });
    await writeFile(disk, content, 'utf-8');
  }

  const written = await settle({ run: saveFile });

  if (Result.isFailure(written)) {
    const problem = buildIoProblem({ error: written.failure, path });
    const failure = buildDocumentFailure({ problem });

    return Result.fail(failure);
  }

  return Result.void;
}

type SaveOrLeaveInput = Readonly<{ current: Option.Option<string>; disk: string; file: PatchEvent['files'][number] }>;

async function saveOrLeaveAlone({ current, disk, file }: SaveOrLeaveInput): Promise<Result.Result<FileOutcome, Failure>> {
  const original = Option.fromNullishOr(file.original);
  const outcome = decideFileOutcome({ current, original });

  if (outcome === 'left_alone') {
    return Result.succeed('left_alone');
  }

  const saved = await savePatchContent({ content: file.content, disk, path: file.path });

  return Result.map(saved, () => outcome);
}

async function writeCheckedPatch({ file, root }: WritePatchFileInput): Promise<Result.Result<FileOutcome, Failure>> {
  const disk = join(root, file.path);
  const hashed = await hashOptionalFile({ path: disk });

  if (Result.isFailure(hashed)) {
    const failure = buildDocumentFailure({ problem: hashed.failure });

    return Result.fail(failure);
  }

  return await saveOrLeaveAlone({ current: hashed.success, disk, file });
}

async function writePatchFile({ file, root }: WritePatchFileInput): Promise<Result.Result<FileOutcome, Failure>> {
  if (!isProjectPath({ path: file.path })) {
    const quoted = JSON.stringify(file.path);
    const message = `The worker sent a patch for ${quoted}, which is not a path inside the project.`;
    const failure = buildProtocolFailure({ message });

    return Result.fail(failure);
  }

  return await writeCheckedPatch({ file, root });
}

function recordPatchFileChange({ fold, outcome, path }: RecordOutcomeInput): void {
  if (fold.command === 'fix' || outcome === 'left_alone') {
    return;
  }

  if (outcome === 'applied') {
    fold.record({ action: 'updated', path, what: 'fix kept' });

    return;
  }

  fold.record({ action: 'created', path, what: 'fix kept' });
}

function holdFixedClauses({ fold, patch, written }: HoldFixedInput): void {
  if (written.some((file) => file.outcome === 'left_alone')) {
    return;
  }

  for (const fixed of patch.fixes) {
    fold.markContractTouched({ name: fixed.contract });

    const event: ClauseEvent = {
      by: 'reading',
      clause: fixed.clause,
      contract: fixed.contract,
      cost_usd: 0,
      event: 'clause',
      findings: [],
      state: 'holds',
    };

    const key = buildDecisionKey({ clause: fixed.clause, contract: fixed.contract });

    fold.addDecision({ decision: { event, isCacheable: false }, key });
  }
}

function collectPatchFiles({ fold, outcomes }: CollectPatchInput): readonly PatchedFile[] {
  const files: PatchedFile[] = [];

  for (const { file, written } of outcomes) {
    if (Result.isFailure(written)) {
      fold.fail({ failure: written.failure });
      files.push({ outcome: 'left_alone', path: file.path });

      continue;
    }

    recordPatchFileChange({ fold, outcome: written.success, path: file.path });
    files.push({ outcome: written.success, path: file.path });
  }

  return files;
}

/** Applies a `patch` event to project source files and merges it into `fold`. */
export async function applyPatchEvent({ fold, patch }: ApplyPatchEventInput): Promise<void> {
  const { root } = fold.context.project;

  const work = Effect.forEach(
    patch.files,
    (file) => Effect.promise(async (): Promise<FileWriteOutcome> => ({ file, written: await writePatchFile({ file, root }) })),
    { concurrency: 1 },
  );

  const outcomes = await Effect.runPromise(work);
  const files = collectPatchFiles({ fold, outcomes });

  holdFixedClauses({ fold, patch, written: files });

  const fixes = patch.fixes.map((fixed) => ({ clause: fixed.clause, contract: fixed.contract }));

  fold.mergePatch({ patch: { accepted_by: [...patch.accepted_by], diff: patch.diff, files, fixes } });
}
