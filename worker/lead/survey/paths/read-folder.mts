/** The folder of a project path. */

/** Input of `readFolder`. */
type ReadFolderInput = { readonly path: string };

/** The folder of a project path, or `''` for a file at the project root. */
export function readFolder({ path }: ReadFolderInput): string {
  const slash = path.lastIndexOf('/');
  const end = Math.max(slash, 0);

  return path.slice(0, end);
}
