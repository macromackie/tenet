import type { Contract } from '../../protocol/index.mts';
import type { ShadowPiece } from './types.mts';

/** Input of `buildShadowMessage`. `signature` is the piece's declarations and doc comments, with no body. */
type BuildShadowMessageInput = {
  readonly contract: Contract;
  readonly count: number;
  readonly index: number;
  readonly piece: ShadowPiece;
  readonly signature: string;
};

/** Builds the message of one shadow job from the contract text and the signature view. The original body is never in it. */
export function buildShadowMessage({ contract, count, index, piece, signature }: BuildShadowMessageInput): string {
  return [
    `Write clean version ${String(index)} of ${String(count)} of the ${piece.kind} \`${piece.entry}\` in \`${piece.path}\`.`,
    'Write it your own way, from the contract and the docs below.',
    '',
    `## Contract \`${contract.name}\``,
    '',
    contract.document,
    '',
    '## Declarations and doc comments of the piece, without bodies',
    '',
    '```',
    signature,
    '```',
  ].join('\n');
}
