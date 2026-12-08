/** Checking whether an IO error indicates a missing file (`ENOENT`). */

/** Input of `isNotFoundError`. */
type IsNotFoundErrorInput = Readonly<{ error: unknown }>;

/** Tells whether an IO failure means the target path does not exist. */
export function isNotFoundError({ error }: IsNotFoundErrorInput): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
