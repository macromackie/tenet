import { extname } from 'node:path';
import { Result } from 'effect';
import { SHADOW_EXTENSIONS, SHADOW_KINDS } from './constants.mts';
import type { ShadowExtension, ShadowPiece, ShadowSkipped } from './types.mts';

/** Input of `checkShadowPiece`. */
type CheckShadowPieceInput = { readonly piece: ShadowPiece };

/**
 * Says whether a piece gets shadow rewrites, and with which extension its clean versions are written. A piece that is
 * not a function or machine, or does not run in isolation, is skipped. One in another language is not supported.
 */
export function checkShadowPiece({ piece }: CheckShadowPieceInput): Result.Result<ShadowExtension, ShadowSkipped> {
  if (!SHADOW_KINDS.has(piece.kind)) {
    return Result.fail({ kind: 'skipped', reason: `a ${piece.kind} piece gets no shadow rewrite` });
  }

  if (!piece.isIsolated) {
    return Result.fail({ kind: 'skipped', reason: 'the piece does not run in isolation' });
  }

  const extension = extname(piece.path);
  const found = SHADOW_EXTENSIONS.get(extension);

  if (found === undefined) {
    return Result.fail({ kind: 'unsupported', reason: `shadow rewrites are not supported for ${piece.path}: only TypeScript and JavaScript are` });
  }

  return Result.succeed(found);
}
