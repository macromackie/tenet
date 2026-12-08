/** Building report `Piece[]` rows from streamed `piece` events and settled contract reports. */
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { ProjectInventory, State } from '../../contracts/index.mts';
import type { ContractReport, Piece } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import type { PieceEvent } from '../fold/index.mts';
import { isUnderPath } from '../selection/index.mts';

const PIECE_CONCURRENCY = 4;

/** Input of `buildReportPieces`. */
type BuildReportPiecesInput = Readonly<{
  after: ProjectInventory;
  context: ProjectContext;
  contracts: readonly ContractReport[];
  pieces: readonly PieceEvent[];
}>;

type BuildOnePieceInput = Readonly<{
  after: ProjectInventory;
  context: ProjectContext;
  contracts: readonly ContractReport[];
  piece: PieceEvent;
}>;

type PathOnlyInput = Readonly<{ path: string }>;
type DisplayPathInput = Readonly<{ root: string; trimmed: string }>;

type CollectStatesInput = Readonly<{
  after: ProjectInventory;
  contracts: readonly ContractReport[];
  trimmedPath: string;
}>;

async function isDirectoryOnDisk({ path }: PathOnlyInput): Promise<boolean> {
  async function isDir(): Promise<boolean> {
    const info = await stat(path);

    return info.isDirectory();
  }

  const settled = await settle({ run: isDir });

  return Result.isSuccess(settled) && settled.success;
}

function collectPieceStates({ after, contracts, trimmedPath }: CollectStatesInput): readonly State[] {
  return contracts
    .filter((contractReport) =>
      after.contracts.some(
        (contract) =>
          contract.name === contractReport.name &&
          contract.governed.some((file) => isUnderPath({ file, path: trimmedPath })),
      ),
    )
    .flatMap((contractReport) => contractReport.clauses.map((clause) => clause.state));
}

async function formatDisplayPath({ root, trimmed }: DisplayPathInput): Promise<string> {
  const fullPath = join(root, trimmed);
  const isFolder = await isDirectoryOnDisk({ path: fullPath });

  if (isFolder) {
    return `${trimmed}/`;
  }

  return trimmed;
}

type AttachPieceReasonInput = Readonly<{ base: Piece; piece: PieceEvent }>;

function attachPieceReason({ base, piece }: AttachPieceReasonInput): Piece {
  if (piece.reason === undefined) {
    return base;
  }

  return { ...base, reason: piece.reason };
}

async function buildOnePiece({ after, context, contracts, piece }: BuildOnePieceInput): Promise<Piece> {
  const trimmed = piece.path.replace(/\/+$/v, '');
  const states = collectPieceStates({ after, contracts, trimmedPath: trimmed });
  const holds = states.filter((state) => state === 'holds').length;
  const unverified = states.filter((state) => state === 'unverified').length;
  const violated = states.filter((state) => state === 'violated').length;
  const displayPath = await formatDisplayPath({ root: context.project.root, trimmed });
  const split = (piece.split ?? []).map((part) => ({ kind: part.kind, path: part.path }));
  const base: Piece = { holds, kind: piece.kind, path: displayPath, split, unverified, violated };

  return attachPieceReason({ base, piece });
}

/** Converts streamed `piece` events into report `Piece` rows with clause counts for contracts governing each piece. */
export async function buildReportPieces({
  after,
  context,
  contracts,
  pieces,
}: BuildReportPiecesInput): Promise<readonly Piece[]> {
  const work = Effect.forEach(
    pieces,
    (piece) => Effect.promise(async () => await buildOnePiece({ after, context, contracts, piece })),
    { concurrency: PIECE_CONCURRENCY },
  );

  return await Effect.runPromise(work);
}
