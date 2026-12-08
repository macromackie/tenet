/** Formatting an on-disk path relative to a project root with `/` separators. */
import { formatRelativePath } from '../../contracts/index.mts';

/** Input of `showProjectPath`. */
type ShowProjectPathInput = Readonly<{ path: string; root: string }>;

/** Formats `path` relative to `root` when inside it, else the path itself, with `/` separators. */
export function showProjectPath({ path, root }: ShowProjectPathInput): string {
  return formatRelativePath({ path, root });
}
