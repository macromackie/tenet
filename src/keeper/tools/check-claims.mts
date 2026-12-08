/** Which job of one keeper wrote each check file in this run. */

/** Input of `CheckClaims.canWrite` and `CheckClaims.claim`. `path` is under the contract's `assets/`. */
type ClaimInput = { readonly owner: string; readonly path: string };

/** Input of `canWrite`: a path and its owner, as for `claim`. */
type CanWriteInput = ClaimInput;

/**
 * The owner of each check file a keeper wrote in this run. Sharpens of different clauses run at the same time, so a
 * file one of them wrote may be written again only by a job with the same owner, never by another clause's sharpen.
 */
export class CheckClaims {
  readonly #owners = new Map<string, string>();

  /** Whether `owner` may write `path`: no other owner wrote it first in this run. */
  canWrite({ owner, path }: CanWriteInput): boolean {
    const held = this.#owners.get(path) ?? owner;

    return held === owner;
  }

  /** Records that `owner` wrote `path`. */
  claim({ owner, path }: ClaimInput): void {
    this.#owners.set(path, owner);
  }
}
