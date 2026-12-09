import { Array as Arr, Option, Order, Result, Schema } from 'effect';
import type { Contract } from '../../protocol/index.mts';
import { buildSubmitTool, decodeSubmission } from '../find/index.mts';
import type { LoopPiece, RankContext, RankedPieces } from './types.mts';

/** Input of `rankPieces`. */
type RankPiecesInput = RankContext & { readonly pieces: readonly LoopPiece[] };

type TieredPiece = { readonly piece: LoopPiece; readonly tier: number };
type ReadSettlementsInput = { readonly contract: Contract };
type ReadPieceTierInput = { readonly piece: LoopPiece };
type PiecesInput = { readonly pieces: readonly LoopPiece[] };
type ApplyOrderInput = { readonly order: readonly string[]; readonly pieces: readonly LoopPiece[] };

const RANK_JOB = 'rank-pieces';
const RANK_SUBMIT_TOOL = 'submit_order';
const RANK_CONVERSATION = 'lead/improve';
const TIER_UNGOVERNED = 0;
const TIER_UNVERIFIED = 1;
const TIER_READING = 2;
const TIER_RANKED = 3;
const TIER_LOW_PRIORITY_OFFSET = 10;
const MIN_PIECES_TO_RANK = 2;

const LOW_PRIORITY_DIRS: ReadonlySet<string> = new Set([
  '__tests__',
  'benchmark',
  'benchmarks',
  'doc',
  'docs',
  'example',
  'examples',
  'fixture',
  'fixtures',
  'test',
  'testdata',
  'tests',
]);

const LOW_PRIORITY_FILE = /(?:_test\.go|_test\.py|^test_.*\.py|\.(?:test|spec)\.[^.\/]+|\.d\.[cm]?ts|\.md)$/iv;

/** Tells whether a piece path points at tests, docs, examples, fixtures, or type declarations rather than runtime code. */
function isLowPriorityPath(path: string): boolean {
  const segments = path.split('/').filter((part) => part !== '');

  const isLowDir = segments.some((part) => {
    const lower = part.toLowerCase();

    return LOW_PRIORITY_DIRS.has(lower);
  });

  if (isLowDir) {
    return true;
  }

  const base = segments.at(-1) ?? '';

  return LOW_PRIORITY_FILE.test(base);
}

const RANK_INSTRUCTIONS = [
  'You are the lead of Tenet. A contract says what must stay true of some code, as clauses.',
  'Each piece below is either ungoverned or governed by a contract whose clauses are settled by script.',
  'Rank the pieces by how likely each holds a real bug (or a bug its existing clauses miss), most likely first.',
  '',
  'Prioritize core engines, parsers, interpreters, state machines, boundary handlers, branching, arithmetic, money,',
  'time, concurrency, quoting/escaping, and error paths ahead of boilerplate, constants, data tables, or thin wrappers.',
  'You have no tools. Judge from the paths, the sizes and any listed clauses.',
  '',
  'Submit with `submit_order`: `{ "order": ["path", ...] }`, every path exactly once.',
].join('\n');

const Paths = Schema.Array(Schema.String);
const RankSubmission = Schema.Struct({ order: Paths });

const BY_TIER = Order.mapInput(Order.Number, (entry: TieredPiece) => entry.tier);
const BY_SIZE = Order.mapInput(Order.Number, (entry: TieredPiece) => entry.piece.size);
const LARGER_FIRST = Order.flip(BY_SIZE);
const BY_PATH = Order.mapInput(Order.String, (entry: TieredPiece) => entry.piece.path);
const WEAKEST_FIRST = Order.combineAll([BY_TIER, LARGER_FIRST, BY_PATH]);

/** How each clause of the contract is settled. A clause with no receipt entry, or no receipt at all, is `none`. */
function readSettlements({ contract }: ReadSettlementsInput): readonly string[] {
  const entries = contract.receipt?.clauses ?? {};

  return contract.clauses.map((clause) => entries[clause.id]?.settled_by ?? 'none');
}

function readBaseTier({ piece }: ReadPieceTierInput): number {
  if (Option.isNone(piece.contract)) {
    return TIER_UNGOVERNED;
  }

  const settlements = readSettlements({ contract: piece.contract.value });

  if (settlements.includes('none')) {
    return TIER_UNVERIFIED;
  }

  if (settlements.includes('reading')) {
    return TIER_READING;
  }

  return TIER_RANKED;
}

/**
 * The tier of a piece, weakest first: in no contract, with an unverified clause, with a clause settled by reading, or
 * the rest. Production code always ranks ahead of test suites, docs, examples, fixtures, and type declarations.
 */
function readPieceTier({ piece }: ReadPieceTierInput): number {
  const base = readBaseTier({ piece });

  if (isLowPriorityPath(piece.path)) {
    return base + TIER_LOW_PRIORITY_OFFSET;
  }

  return base;
}

/**
 * Sorts pieces by tier, weakest first. Within a tier the larger file comes first, and equal sizes go by path, so equal
 * inputs give one order.
 */
function sortByWeakness({ pieces }: PiecesInput): readonly TieredPiece[] {
  const tiered = pieces.map((piece) => ({ piece, tier: readPieceTier({ piece }) }));

  return Arr.sort(tiered, WEAKEST_FIRST);
}

/** One piece as the ranking job sees it: its path, size and contract, then its clauses. */
function describePiece(piece: LoopPiece): string {
  const size = String(piece.size);

  if (Option.isNone(piece.contract)) {
    return `${piece.path} (${size} bytes, in no contract)`;
  }

  const { clauses, name } = piece.contract.value;
  const sentences = clauses.map((clause) => `  - ${clause.sentence}`);

  return [`${piece.path} (${size} bytes, contract ${name})`, ...sentences].join('\n');
}

/** The ranking job's message: every piece to rank, in fallback order. */
function buildRankMessage({ pieces }: PiecesInput): string {
  const described = pieces.map((piece) => describePiece(piece));

  return ['Rank these pieces.', '', ...described].join('\n');
}

/**
 * Puts the pieces in the submitted order of paths. A path that names no piece, or names one twice, is ignored, and
 * pieces the order leaves out follow in fallback order.
 */
function applyOrder({ order, pieces }: ApplyOrderInput): readonly LoopPiece[] {
  const entries = pieces.map((piece) => [piece.path, piece] as const);
  const pathPieces: ReadonlyMap<string, LoopPiece> = new Map(entries);
  const orderedPieces = new Set<LoopPiece>();

  for (const path of order) {
    const piece = pathPieces.get(path);

    if (piece !== undefined) {
      orderedPieces.add(piece);
    }
  }

  const rest = pieces.filter((piece) => !orderedPieces.has(piece));

  return [...orderedPieces, ...rest];
}

/**
 * Orders pieces by how likely each holds a bug: one lead job with no tools that submits an order of paths. When the
 * job fails, the pieces keep their fallback order.
 */
async function orderByLikelyBug({ model, pieces, runAgent }: RankPiecesInput): Promise<RankedPieces> {
  const submit = buildSubmitTool({ description: 'Submit the paths, most likely to hold a bug first.', name: RANK_SUBMIT_TOOL, schema: RankSubmission });
  const message = buildRankMessage({ pieces });
  const outcome = await runAgent({ conversation: RANK_CONVERSATION, fork: true, instructions: RANK_INSTRUCTIONS, job: RANK_JOB, message, model, role: 'lead', submit, tools: [] });
  const decoded = decodeSubmission({ outcome, schema: RankSubmission });

  if (Result.isFailure(decoded)) {
    return { costUsd: outcome.costUsd, pieces };
  }

  const ordered = applyOrder({ order: decoded.success.order, pieces });

  return { costUsd: outcome.costUsd, pieces: ordered };
}

/** Ranks one tier group by bug likelihood when it has at least `MIN_PIECES_TO_RANK` pieces, else returns it as-is. */
async function rankTierGroup({ model, pieces, runAgent }: RankPiecesInput): Promise<RankedPieces> {
  if (pieces.length < MIN_PIECES_TO_RANK) {
    return { costUsd: 0, pieces };
  }

  return await orderByLikelyBug({ model, pieces, runAgent });
}

type RankRestPiecesInput = RankPiecesInput & { readonly hasUngoverned: boolean };

/** Ranks script-settled production pieces only when no ungoverned production work already dominates the run. */
async function rankRestPieces({ hasUngoverned, model, pieces, runAgent }: RankRestPiecesInput): Promise<RankedPieces> {
  if (hasUngoverned) {
    return { costUsd: 0, pieces };
  }

  return await rankTierGroup({ model, pieces, runAgent });
}

/**
 * Ranks pieces weakest first: ungoverned production code (ranked by bug likelihood when >= 2 pieces), then pieces
 * with an unverified clause, then pieces with a clause settled by reading, then script-settled production code
 * (ranked by bug likelihood only when no ungoverned production pieces exist and >= 2 pieces remain), and finally
 * low-priority test/doc/fixture/type pieces. Within a tier, and when a ranking job fails, the larger file comes first.
 * Equal inputs and equal job outcomes give one order.
 */
export async function rankPieces({ model, pieces, runAgent }: RankPiecesInput): Promise<RankedPieces> {
  const sorted = sortByWeakness({ pieces });
  const prodUngoverned = sorted.filter((entry) => entry.tier === TIER_UNGOVERNED).map((entry) => entry.piece);
  const prodMiddle = sorted.filter((entry) => entry.tier > TIER_UNGOVERNED && entry.tier < TIER_RANKED).map((entry) => entry.piece);
  const prodRest = sorted.filter((entry) => entry.tier === TIER_RANKED).map((entry) => entry.piece);
  const lowPriority = sorted.filter((entry) => entry.tier > TIER_RANKED).map((entry) => entry.piece);
  const rankedUngoverned = await rankTierGroup({ model, pieces: prodUngoverned, runAgent });
  const rankedRest = await rankRestPieces({ hasUngoverned: prodUngoverned.length > 0, model, pieces: prodRest, runAgent });

  return {
    costUsd: rankedUngoverned.costUsd + rankedRest.costUsd,
    pieces: [...rankedUngoverned.pieces, ...prodMiddle, ...rankedRest.pieces, ...lowPriority],
  };
}
