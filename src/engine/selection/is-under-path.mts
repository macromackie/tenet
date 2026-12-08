/** Checking whether a root-relative file path lies at or beneath a folder or file path. */

/** Input of `isUnderPath`. */
type IsUnderPathInput = Readonly<{ file: string; path: string }>;

/** Tells whether `file` equals `path` or lies beneath it. `.` matches the whole project. */
export function isUnderPath({ file, path }: IsUnderPathInput): boolean {
  if (path === '.' || file === path) {
    return true;
  }

  return file.startsWith(`${path}/`);
}
